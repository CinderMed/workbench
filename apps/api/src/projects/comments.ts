/**
 * Comments (A6, #43, project format 1.6.0): threads on a column, role, row or value map, and on one
 * of a row's cells (`on.field`) or of a value map's entries (`on.entry`). Each comment is a row of
 * its own (`entities`, kind `comment`, `parent_id` = the object's `kind/id`), so two people
 * commenting on the same object never conflict; the project file has them in the object's
 * `review.comments`. A reply joins the thread of the comment it answers (the root's id). Mentions
 * are `@Name` in the text, with a "mentions me" filter; nothing is sent to anyone.
 *
 * Who may do what: comment and resolve need `comment`; editing a text needs its author; deleting
 * a comment (with its replies) needs its author or `manage`. Every write keeps the project
 * schema-valid, or nothing is kept.
 */
import { randomBytes } from "node:crypto";
import { type ProjectFile, validateProjectSchema } from "@cindermed/model";
import { sql } from "kysely";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { User } from "../auth.js";
import type { Db } from "../db/connect.js";
import { allow, can } from "../permissions.js";
import { ProblemError, notFound } from "../problem.js";
import { loadProject, targetKey } from "./repository.js";

export interface CommentData {
  readonly id: string;
  readonly author: string;
  readonly createdAt: string;
  readonly text: string;
  readonly replyTo?: string;
  readonly resolved?: boolean;
  readonly on?: { readonly field: string } | { readonly entry: string };
}

const KINDS = ["column", "instance", "mapping", "valueMap"] as const;
type ReviewedKind = (typeof KINDS)[number];

function caller(request: FastifyRequest): User {
  const user = request.user;
  if (user === undefined) throw new Error("the authentication hook did not run");
  return user;
}

const commentId = () => `cmt_${Array.from(randomBytes(16), (b) => (b % 36).toString(36)).join("")}`;

/** The version a write read, from `If-Match`, as for the objects (ADR-0028). */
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

/** The object a comment is on, from the project file. */
function objectOf(
  file: ProjectFile,
  kind: ReviewedKind,
  id: string,
): Record<string, unknown> | undefined {
  const list: readonly { id: string }[] =
    kind === "column"
      ? file.sources.flatMap((s) => s.columns)
      : kind === "instance"
        ? file.instances
        : kind === "mapping"
          ? file.mappings
          : file.valueMaps;
  return list.find((o) => o.id === id);
}

const unprocessable = (detail: string) =>
  new ProblemError({
    code: "invalid-comment",
    status: 422,
    title: "The comment is not valid",
    detail,
  });

/** The project after a comment write must still match the schema; otherwise nothing is kept. */
async function checkProject(trx: Db, projectId: string): Promise<void> {
  const stored = await loadProject(trx, projectId);
  if (stored === undefined) throw notFound(`no project ${projectId}`);
  const results = validateProjectSchema(stored.file);
  if (results.length > 0)
    throw new ProblemError({
      code: "invalid-project",
      status: 422,
      title: "The project would not match the schema",
      detail: "The comment is refused: the project after it would not match the project schema.",
      results,
    });
}

interface CommentRow {
  id: string;
  parent_id: string | null;
  version: string;
  data: Record<string, unknown>;
}

const shape = (row: CommentRow) => {
  const [kind = "", ...rest] = (row.parent_id ?? "").split("/");
  return { ...row.data, target: { kind, id: rest.join("/") }, version: row.version };
};

export function commentRoutes(app: FastifyInstance, db: Db): void {
  app.get<{
    Params: { p: string };
    Querystring: { target?: string; unresolved?: string; mentions?: string };
  }>(
    "/api/projects/:p/comments",
    {
      schema: {
        summary: "The comments of a project, or of one object (`target=kind/id`)",
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            target: {
              type: "string",
              pattern: "^(column|instance|mapping|valueMap)/[A-Za-z0-9_-]{6,64}$",
            },
            unresolved: { const: "true" },
            mentions: { const: "me" },
          },
        },
      },
    },
    async (request) => {
      const { p } = request.params;
      const user = caller(request);
      await allow(db, p, user, "read");
      let query = db
        .selectFrom("entities")
        .select(["id", "parent_id", "version", "data"])
        .where("project_id", "=", p)
        .where("kind", "=", "comment");
      if (request.query.target !== undefined)
        query = query.where("parent_id", "=", request.query.target);
      if (request.query.unresolved === "true")
        query = query.where(sql<boolean>`coalesce((data->>'resolved')::boolean, false) = false`);
      if (request.query.mentions === "me")
        query = query.where(
          sql<boolean>`position(lower(${`@${user.name}`}) in lower(data->>'text')) > 0`,
        );
      const rows = await query.orderBy("parent_id").orderBy("position").execute();
      return rows.map(shape);
    },
  );

  app.post<{
    Params: { p: string };
    Body: {
      target: { kind: ReviewedKind; id: string };
      text: string;
      replyTo?: string;
      on?: { field: string } | { entry: string };
    };
  }>(
    "/api/projects/:p/comments",
    {
      schema: {
        summary: "Comment on an object, a cell of a row or an entry of a value map, or reply",
        body: {
          type: "object",
          required: ["target", "text"],
          additionalProperties: false,
          properties: {
            target: {
              type: "object",
              required: ["kind", "id"],
              additionalProperties: false,
              properties: { kind: { type: "string", enum: KINDS }, id: { type: "string" } },
            },
            text: { type: "string", minLength: 1, maxLength: 10_000 },
            replyTo: { type: "string" },
            on: {
              oneOf: [
                {
                  type: "object",
                  required: ["field"],
                  additionalProperties: false,
                  properties: { field: { type: "string", minLength: 1 } },
                },
                {
                  type: "object",
                  required: ["entry"],
                  additionalProperties: false,
                  properties: { entry: { type: "string" } },
                },
              ],
            },
          },
        },
      },
    },
    async (request, reply) => {
      const { p } = request.params;
      const user = caller(request);
      await allow(db, p, user, "comment");
      const { target, replyTo, on } = request.body;
      const text = request.body.text.trim();
      if (text === "") throw unprocessable("A comment needs a text.");
      const created = await db.transaction().execute(async (trx) => {
        await trx
          .selectFrom("projects")
          .select("id")
          .where("id", "=", p)
          .forUpdate()
          .executeTakeFirst();
        const stored = await loadProject(trx, p);
        if (stored === undefined) throw notFound(`no project ${p}`);
        const object = objectOf(stored.file, target.kind, target.id);
        if (object === undefined) throw notFound(`no ${target.kind} ${target.id}`);
        if (on !== undefined && "entry" in on) {
          const entries = (object["entries"] as { sourceValue: string }[] | undefined) ?? [];
          if (target.kind !== "valueMap" || !entries.some((e) => e.sourceValue === on.entry))
            throw unprocessable("An entry comment names one of the value map's source values.");
        }
        const parent = targetKey(target.kind, target.id);
        // A reply joins the thread of the comment it answers.
        let root: string | undefined;
        if (replyTo !== undefined) {
          const answered = await trx
            .selectFrom("entities")
            .select(["data"])
            .where("project_id", "=", p)
            .where("kind", "=", "comment")
            .where("id", "=", replyTo)
            .where("parent_id", "=", parent)
            .executeTakeFirst();
          if (answered === undefined)
            throw unprocessable("A reply answers a comment on the same object.");
          const up = answered.data["replyTo"];
          root = typeof up === "string" ? up : replyTo;
        }
        const now = new Date();
        // A comment lives in the object's review: an object without one starts at "todo".
        if (object["review"] === undefined) {
          const data = { ...object, review: { status: "todo" } };
          delete (data as Record<string, unknown>)["comments"];
          const row = await trx
            .updateTable("entities")
            .set({
              data: JSON.stringify(data),
              version: sql<string>`version + 1`,
              updated_by: user.id,
              updated_at: now,
            })
            .where("project_id", "=", p)
            .where("kind", "=", target.kind)
            .where("id", "=", target.id)
            .returning("version")
            .executeTakeFirstOrThrow();
          await trx
            .insertInto("entity_revisions")
            .values({
              project_id: p,
              kind: target.kind,
              id: target.id,
              version: row.version,
              change: "update",
              data: JSON.stringify(data),
              author: user.id,
              at: now,
            })
            .execute();
        }
        const comment: CommentData = {
          id: commentId(),
          author: user.name,
          createdAt: now.toISOString().replace(/\.\d{3}Z$/, "Z"),
          text,
          ...(root === undefined ? {} : { replyTo: root }),
          ...(on === undefined ? {} : { on }),
        };
        const last = await trx
          .selectFrom("entities")
          .select((eb) => eb.fn.max("position").as("max"))
          .where("project_id", "=", p)
          .where("kind", "=", "comment")
          .where("parent_id", "=", parent)
          .executeTakeFirst();
        const row = await trx
          .insertInto("entities")
          .values({
            project_id: p,
            kind: "comment",
            id: comment.id,
            parent_id: parent,
            position: (last?.max ?? -1) + 1,
            data: JSON.stringify(comment),
            updated_by: user.id,
          })
          .returning(["id", "parent_id", "version", "data"])
          .executeTakeFirstOrThrow();
        await trx
          .insertInto("entity_revisions")
          .values({
            project_id: p,
            kind: "comment",
            id: comment.id,
            version: row.version,
            change: "create",
            data: JSON.stringify(comment),
            author: user.id,
            at: now,
          })
          .execute();
        await checkProject(trx, p);
        return row;
      });
      return reply.status(201).send(shape(created));
    },
  );

  /** The comment and who wrote it (the author of its first revision). */
  const commentAndAuthor = async (trx: Db, p: string, id: string) => {
    const row = await trx
      .selectFrom("entities")
      .select(["id", "parent_id", "version", "data"])
      .where("project_id", "=", p)
      .where("kind", "=", "comment")
      .where("id", "=", id)
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined) return undefined;
    const first = await trx
      .selectFrom("entity_revisions")
      .select("author")
      .where("project_id", "=", p)
      .where("kind", "=", "comment")
      .where("id", "=", id)
      .orderBy("at")
      .limit(1)
      .executeTakeFirst();
    return { row, authorId: first?.author };
  };

  const conflict = (row: CommentRow) =>
    new ProblemError({
      code: "conflict",
      status: 409,
      title: "Changed since it was read",
      detail: "Someone else changed or deleted the comment since it was read.",
      conflicts: [{ kind: "comment", id: row.id, version: row.version, value: row.data }],
    });

  app.patch<{ Params: { p: string; id: string }; Body: { resolved?: boolean; text?: string } }>(
    "/api/projects/:p/comments/:id",
    {
      schema: {
        summary: "Resolve or reopen a comment, or change its text (its author only)",
        body: {
          type: "object",
          additionalProperties: false,
          minProperties: 1,
          properties: {
            resolved: { type: "boolean" },
            text: { type: "string", minLength: 1, maxLength: 10_000 },
          },
        },
      },
    },
    async (request) => {
      const { p, id } = request.params;
      const user = caller(request);
      await allow(db, p, user, "comment");
      const read = readVersion(request);
      return db.transaction().execute(async (trx) => {
        await trx
          .selectFrom("projects")
          .select("id")
          .where("id", "=", p)
          .forUpdate()
          .executeTakeFirst();
        const found = await commentAndAuthor(trx, p, id);
        if (found === undefined) throw notFound(`no comment ${id}`);
        if (found.row.version !== read) throw conflict(found.row);
        const { text, resolved } = request.body;
        if (text !== undefined && found.authorId !== user.id)
          throw new ProblemError({
            code: "forbidden",
            status: 403,
            title: "Not allowed",
            detail: "Only its author can change a comment's text.",
          });
        const data = {
          ...found.row.data,
          ...(text === undefined ? {} : { text: text.trim() }),
          ...(resolved === undefined ? {} : { resolved }),
        };
        const now = new Date();
        const row = await trx
          .updateTable("entities")
          .set({
            data: JSON.stringify(data),
            version: sql<string>`version + 1`,
            updated_by: user.id,
            updated_at: now,
          })
          .where("project_id", "=", p)
          .where("kind", "=", "comment")
          .where("id", "=", id)
          .returning(["id", "parent_id", "version", "data"])
          .executeTakeFirstOrThrow();
        await trx
          .insertInto("entity_revisions")
          .values({
            project_id: p,
            kind: "comment",
            id,
            version: row.version,
            change: "update",
            data: JSON.stringify(data),
            author: user.id,
            at: now,
          })
          .execute();
        await checkProject(trx, p);
        return shape(row);
      });
    },
  );

  app.delete<{ Params: { p: string; id: string } }>(
    "/api/projects/:p/comments/:id",
    { schema: { summary: "Delete a comment, with its replies (its author, or an owner)" } },
    async (request, reply) => {
      const { p, id } = request.params;
      const user = caller(request);
      const role = await allow(db, p, user, "read");
      const read = readVersion(request);
      await db.transaction().execute(async (trx) => {
        await trx
          .selectFrom("projects")
          .select("id")
          .where("id", "=", p)
          .forUpdate()
          .executeTakeFirst();
        const found = await commentAndAuthor(trx, p, id);
        if (found === undefined) throw notFound(`no comment ${id}`);
        if (found.authorId !== user.id && !can(role, "manage"))
          throw new ProblemError({
            code: "forbidden",
            status: 403,
            title: "Not allowed",
            detail: "Only its author or an owner can delete a comment.",
          });
        if (found.row.version !== read) throw conflict(found.row);
        const gone = await trx
          .deleteFrom("entities")
          .where("project_id", "=", p)
          .where("kind", "=", "comment")
          .where((eb) => eb.or([eb("id", "=", id), eb(sql`data->>'replyTo'`, "=", id)]))
          .returning(["id", "version"])
          .execute();
        const now = new Date();
        await trx
          .insertInto("entity_revisions")
          .values(
            gone.map((g) => ({
              project_id: p,
              kind: "comment" as const,
              id: g.id,
              version: g.version,
              change: "delete" as const,
              data: null,
              author: user.id,
              at: now,
            })),
          )
          .execute();
      });
      return reply.status(204).send();
    },
  );
}
