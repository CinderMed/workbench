/**
 * Project routes (specification, "REST API", #219): import and JSON export of a project file (H3),
 * the project settings, and its objects one by one. Every route checks the caller's role in the
 * project (`allow`, specification "Permissions").
 */
import {
  type Change,
  type ProjectFile,
  objectKey,
  parseProject,
  serializeProject,
} from "@cindermed/model";
import type { TerminologyService } from "@cindermed/terminology";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { User } from "../auth.js";
import type { Db } from "../db/connect.js";
import type { EntityKind, MemberRole } from "../db/schema.js";
import { allow, can } from "../permissions.js";
import { ProblemError, notFound, sendProblem } from "../problem.js";
import { hasCodings, verifyChanges } from "../terminology/verify.js";
import {
  type VersionedChange,
  type WriteResult,
  importProject,
  loadProject,
  newId,
  writeChanges,
} from "./repository.js";

declare module "fastify" {
  interface FastifyRequest {
    /** The authenticated caller (set by the app's authentication hook). */
    user?: User;
  }
}

const ENTITY_KINDS: readonly EntityKind[] = [
  "source",
  "column",
  "sourceRelation",
  "instance",
  "mapping",
  "valueMap",
];

const kindParam = {
  type: "object",
  required: ["p", "kind"],
  properties: { p: { type: "string" }, kind: { type: "string", enum: ENTITY_KINDS } },
} as const;
const objectParam = {
  type: "object",
  required: ["p", "kind", "id"],
  properties: { ...kindParam.properties, id: { type: "string" } },
} as const;

function caller(request: FastifyRequest): User {
  const user = request.user;
  if (user === undefined) throw new Error("the authentication hook did not run");
  return user;
}

/** The objects of one kind in a file, with their parent for columns. */
function objectsOf(
  file: ProjectFile,
  kind: EntityKind,
): { value: unknown; id: string; parentId?: string }[] {
  switch (kind) {
    case "source":
      return file.sources.map((s) => {
        const copy: Record<string, unknown> = { ...s };
        delete copy["columns"];
        return { id: s.id, value: copy };
      });
    case "column":
      return file.sources.flatMap((s) =>
        s.columns.map((c) => ({ id: c.id, value: c, parentId: s.id })),
      );
    case "sourceRelation":
      return (file.sourceRelations ?? []).map((r) => ({ id: r.id, value: r }));
    case "instance":
      return file.instances.map((i) => ({ id: i.id, value: i }));
    case "mapping":
      return file.mappings.map((m) => ({ id: m.id, value: m }));
    case "valueMap":
      return file.valueMaps.map((v) => ({ id: v.id, value: v }));
  }
}

/** Answers a refused write with its problem. */
function writeProblem(result: Exclude<WriteResult, { ok: true }>): ProblemError {
  switch (result.reason) {
    case "noProject":
      return notFound("no such project");
    case "invalid":
      return new ProblemError({
        code: "invalid-project",
        status: 422,
        title: "The project would not match the schema",
        detail: "The change is refused: the project after it would not match the project schema.",
        results: result.results,
      });
    case "missing":
      return notFound(result.message);
    case "exists":
      return new ProblemError({
        code: "already-exists",
        status: 409,
        title: "The object already exists",
        detail: result.message,
      });
    case "refused":
      return new ProblemError({
        code: "change-refused",
        status: 422,
        title: "The change is refused",
        detail: result.message,
      });
    case "forbidden":
      return new ProblemError({
        code: "forbidden",
        status: 403,
        title: "Not allowed",
        detail:
          result.needs.length === 1 && result.needs[0] === "approve"
            ? `Only owners and reviewers may approve, or change an approved status (${result.kind} ${result.id}).`
            : `Your role cannot make this change to ${result.kind} ${result.id}.`,
        needs: result.needs,
      });
    case "conflict":
      // The specification answers 409, with the current version, so the UI can compare (A3).
      return new ProblemError({
        code: "conflict",
        status: 409,
        title: "Changed since it was read",
        detail:
          "Someone else changed or deleted the object since it was read: compare with the current version and choose which to keep.",
        conflicts: result.conflicts,
      });
  }
}

/** One change of a batch, as sent. */
type BatchChange =
  | { op: "create"; kind: EntityKind; value: Record<string, unknown>; parentId?: string }
  | {
      op: "update";
      kind: EntityKind | "project";
      id: string;
      value: Record<string, unknown>;
      readVersion: string;
    }
  | { op: "delete"; kind: EntityKind; id: string; readVersion: string };

const VERSION = { type: "string", pattern: "^[0-9]+$" } as const;
const batchItem = {
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["op", "kind", "value"],
      properties: {
        op: { const: "create" },
        kind: { type: "string", enum: ENTITY_KINDS },
        value: { type: "object" },
        parentId: { type: "string" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["op", "kind", "id", "value", "readVersion"],
      properties: {
        op: { const: "update" },
        kind: { type: "string", enum: [...ENTITY_KINDS, "project"] },
        id: { type: "string" },
        value: { type: "object" },
        readVersion: VERSION,
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["op", "kind", "id", "readVersion"],
      properties: {
        op: { const: "delete" },
        kind: { type: "string", enum: ENTITY_KINDS },
        id: { type: "string" },
        readVersion: VERSION,
      },
    },
  ],
} as const;

/** An object's version as an entity tag (`"3"`). */
const etag = (version: string | undefined) => `"${version ?? ""}"`;

/**
 * The version a write read, from `If-Match` (`"3"` or `3`). Every update and delete must carry
 * one (A3): without it the API cannot tell a lost update, so it answers 428.
 */
function readVersion(request: FastifyRequest): string {
  const header = request.headers["if-match"];
  const match = typeof header === "string" ? /^\s*(?:W\/)?"?(\d+)"?\s*$/.exec(header) : null;
  if (match?.[1] === undefined)
    throw new ProblemError({
      code: "precondition-required",
      status: 428,
      title: "If-Match required",
      detail: "Send the version you read in If-Match, so a change made meanwhile is not lost.",
    });
  return match[1];
}

export function projectRoutes(
  app: FastifyInstance,
  db: Db,
  terminology?: TerminologyService,
): void {
  /**
   * The changes with their codes checked (E4): before the write, outside its transaction. Only for
   * a role that may edit, so a refused write never reaches the terminology server.
   */
  const checked = async (
    p: string,
    role: MemberRole,
    changes: VersionedChange[],
  ): Promise<VersionedChange[]> =>
    can(role, "edit") && hasCodings(changes)
      ? verifyChanges(changes, (await loadProject(db, p))?.file, { service: terminology })
      : changes;

  app.post(
    "/api/projects::import",
    { schema: { summary: "New project from a project file (H3)", body: { type: "object" } } },
    async (request, reply) => {
      const parsed = parseProject(JSON.stringify(request.body));
      const errors = parsed.results.filter((r) => r.severity === "error");
      if (parsed.project === undefined || errors.length > 0)
        return sendProblem(reply, {
          code: "invalid-project-file",
          status: 422,
          title: "The project file is not valid",
          detail: "The file does not match the project schema, or cannot be migrated.",
          results: errors,
        });
      const id = await importProject(db, caller(request), parsed.project);
      return reply.status(201).header("location", `/api/projects/${id}`).send({ id });
    },
  );

  app.get(
    "/api/projects",
    { schema: { summary: "The projects the caller is a member of" } },
    async (request) => {
      const rows = await db
        .selectFrom("projects")
        .innerJoin("project_members", "project_members.project_id", "projects.id")
        .select(["projects.id", "projects.settings", "projects.version", "project_members.role"])
        .where("project_members.user_id", "=", caller(request).id)
        .orderBy("projects.created_at")
        .execute();
      return rows.map((r) => ({
        id: r.id,
        name: r.settings["name"],
        fhirVersion: r.settings["fhirVersion"],
        role: r.role,
        version: r.version,
      }));
    },
  );

  app.get<{ Params: { p: string } }>(
    "/api/projects/:p",
    { schema: { summary: "The project settings" } },
    async (request, reply) => {
      const { p } = request.params;
      await allow(db, p, caller(request), "read");
      const stored = await loadProject(db, p);
      if (stored === undefined) throw notFound(`no project ${p}`);
      const version = stored.versions.get(objectKey("project", p));
      return reply
        .header("etag", etag(version))
        .send({ id: p, version, settings: stored.file.project });
    },
  );

  app.patch<{ Params: { p: string }; Body: Record<string, unknown> }>(
    "/api/projects/:p",
    { schema: { summary: "Change the project settings", body: { type: "object" } } },
    async (request) => {
      const { p } = request.params;
      const user = caller(request);
      const role = await allow(db, p, user, "manage");
      const read = readVersion(request);
      const stored = await loadProject(db, p);
      if (stored === undefined) throw notFound(`no project ${p}`);
      const value = { ...stored.file.project, ...request.body, id: p };
      const result = await writeChanges(db, p, user, role, [
        { op: "update", kind: "project", id: p, value, readVersion: read },
      ]);
      if (!result.ok) throw writeProblem(result);
      return { id: p, version: result.versions.get(objectKey("project", p)), settings: value };
    },
  );

  app.get<{ Params: { p: string } }>(
    "/api/projects/:p/file",
    {
      schema: {
        summary:
          "The project file with the version of every object (the grid's store loads it, ADR-0021)",
      },
    },
    async (request) => {
      const { p } = request.params;
      await allow(db, p, caller(request), "read");
      const stored = await loadProject(db, p);
      if (stored === undefined) throw notFound(`no project ${p}`);
      return { project: stored.file, versions: Object.fromEntries(stored.versions) };
    },
  );

  app.post<{ Params: { p: string }; Body: { format?: string } }>(
    "/api/projects/:p/exports",
    {
      schema: {
        summary: "Export the project",
        body: {
          type: "object",
          required: ["format"],
          properties: { format: { type: "string", enum: ["json"] } },
        },
      },
    },
    async (request, reply: FastifyReply) => {
      const { p } = request.params;
      await allow(db, p, caller(request), "export");
      const stored = await loadProject(db, p);
      if (stored === undefined) throw notFound(`no project ${p}`);
      return reply
        .type("application/json")
        .header("content-disposition", `attachment; filename="${p}.json"`)
        .send(serializeProject(stored.file));
    },
  );

  app.get<{ Params: { p: string; kind: EntityKind } }>(
    "/api/projects/:p/entities/:kind",
    { schema: { summary: "The objects of one kind", params: kindParam } },
    async (request) => {
      const { p, kind } = request.params;
      await allow(db, p, caller(request), "read");
      const stored = await loadProject(db, p);
      if (stored === undefined) throw notFound(`no project ${p}`);
      return objectsOf(stored.file, kind).map((o) => ({
        kind,
        ...o,
        version: stored.versions.get(objectKey(kind, o.id)),
      }));
    },
  );

  app.get<{ Params: { p: string; kind: EntityKind; id: string } }>(
    "/api/projects/:p/entities/:kind/:id",
    { schema: { summary: "One object", params: objectParam } },
    async (request, reply) => {
      const { p, kind, id } = request.params;
      await allow(db, p, caller(request), "read");
      const stored = await loadProject(db, p);
      const found =
        stored === undefined ? undefined : objectsOf(stored.file, kind).find((o) => o.id === id);
      if (stored === undefined || found === undefined) throw notFound(`no ${kind} ${id}`);
      const version = stored.versions.get(objectKey(kind, id));
      return reply.header("etag", etag(version)).send({ kind, ...found, version });
    },
  );

  app.post<{
    Params: { p: string; kind: EntityKind };
    Body: { value: Record<string, unknown>; parentId?: string };
  }>(
    "/api/projects/:p/entities/:kind",
    {
      schema: {
        summary: "Create an object (the server gives it an id when the value has none)",
        params: kindParam,
        body: {
          type: "object",
          required: ["value"],
          properties: { value: { type: "object" }, parentId: { type: "string" } },
        },
      },
    },
    async (request, reply) => {
      const { p, kind } = request.params;
      const user = caller(request);
      // The change decides what it needs of the role (A5, review-rules.ts).
      const role = await allow(db, p, user, "read");
      const id =
        typeof request.body.value["id"] === "string" ? request.body.value["id"] : newId(kind);
      const value = { ...request.body.value, id };
      const [change] = await checked(p, role, [
        {
          op: "create",
          kind,
          value,
          ...(request.body.parentId === undefined ? {} : { parentId: request.body.parentId }),
        } as Change,
      ]);
      if (change === undefined) throw new Error("no change");
      const result = await writeChanges(db, p, user, role, [change]);
      if (!result.ok) throw writeProblem(result);
      return reply
        .status(201)
        .header("location", `/api/projects/${p}/entities/${kind}/${id}`)
        .send({
          kind,
          id,
          value: change.op === "delete" ? value : change.value,
          version: result.versions.get(objectKey(kind, id)),
        });
    },
  );

  app.put<{
    Params: { p: string; kind: EntityKind; id: string };
    Body: { value: Record<string, unknown> };
  }>(
    "/api/projects/:p/entities/:kind/:id",
    {
      schema: {
        summary: "Replace an object",
        params: objectParam,
        body: { type: "object", required: ["value"], properties: { value: { type: "object" } } },
      },
    },
    async (request) => {
      const { p, kind, id } = request.params;
      const user = caller(request);
      // The change decides what it needs of the role (A5, review-rules.ts).
      const role = await allow(db, p, user, "read");
      const read = readVersion(request);
      const [change] = await checked(p, role, [
        { op: "update", kind, id, value: request.body.value, readVersion: read } as VersionedChange,
      ]);
      if (change === undefined) throw new Error("no change");
      const result = await writeChanges(db, p, user, role, [change]);
      if (!result.ok) throw writeProblem(result);
      const version = result.versions.get(objectKey(kind, id));
      return { kind, id, value: change.op === "delete" ? null : change.value, version };
    },
  );

  app.post<{ Params: { p: string }; Body: { changes: BatchChange[] } }>(
    "/api/projects/:p/entities::batch",
    {
      schema: {
        summary: "Apply several changes in one transaction, all or nothing (D8, A3)",
        body: {
          type: "object",
          required: ["changes"],
          additionalProperties: false,
          properties: { changes: { type: "array", minItems: 1, maxItems: 2000, items: batchItem } },
        },
      },
    },
    async (request) => {
      const { p } = request.params;
      const user = caller(request);
      const { changes } = request.body;
      // Settings need `manage`; every other change needs `edit`.
      // The change decides what it needs of the role (A5, review-rules.ts).
      const role = await allow(db, p, user, "read");
      if (changes.some((c) => c.kind === "project")) await allow(db, p, user, "manage");
      const prepared: VersionedChange[] = await checked(
        p,
        role,
        changes.map((c) => {
          if (c.op === "create") {
            const id = typeof c.value["id"] === "string" ? c.value["id"] : newId(c.kind);
            return {
              op: "create",
              kind: c.kind,
              value: { ...c.value, id },
              ...(c.parentId === undefined ? {} : { parentId: c.parentId }),
            } as VersionedChange;
          }
          return { ...c } as VersionedChange;
        }),
      );
      const result = await writeChanges(db, p, user, role, prepared);
      if (!result.ok) throw writeProblem(result);
      return {
        objects: prepared.map((c) => {
          const id = c.op === "create" ? c.value.id : c.id;
          return {
            op: c.op,
            kind: c.kind,
            id,
            version: result.versions.get(objectKey(c.kind, id)) ?? null,
          };
        }),
      };
    },
  );

  app.delete<{ Params: { p: string; kind: EntityKind; id: string } }>(
    "/api/projects/:p/entities/:kind/:id",
    { schema: { summary: "Delete an object", params: objectParam } },
    async (request, reply) => {
      const { p, kind, id } = request.params;
      const user = caller(request);
      // The change decides what it needs of the role (A5, review-rules.ts).
      const role = await allow(db, p, user, "read");
      const read = readVersion(request);
      const result = await writeChanges(db, p, user, role, [
        { op: "delete", kind, id, readVersion: read },
      ]);
      if (!result.ok) throw writeProblem(result);
      return reply.status(204).send();
    },
  );
}
