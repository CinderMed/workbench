/**
 * FHIR definition routes (ADR-0030, #230): the API serves each project's compact definition index
 * (ADR-0013) to the project's members, so the browser's FHIR checks and path picker work in the
 * production build, and takes IG packages uploaded as `.tgz` files (A1).
 *
 * - `GET /api/projects/{p}/fhir-defs`: the project's index id, built on first use.
 * - `GET /api/projects/{p}/fhir-defs/{indexId}/{file}`: a file of that index, cacheable forever
 *   (the id is the SHA-256 of `index.json`). Only the project's current index is served.
 * - `GET|POST /api/projects/{p}/fhir-packages`, `DELETE …/fhir-packages/{id}/{version}`: the
 *   project's uploaded packages.
 */
import { PackageConflictError, PackageError } from "@cindermed/fhir-packages";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { User } from "../auth.js";
import type { Db } from "../db/connect.js";
import { allow } from "../permissions.js";
import { ProblemError, notFound } from "../problem.js";
import type { FhirStore, ProjectIndex, ProjectPackage } from "./store.js";

/** Largest uploaded package tarball: IG packages are a few MB; the core packages are not uploaded. */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

/** The media types an uploaded package may be sent as: its bytes, unchanged. */
const TARBALL_TYPES = ["application/gzip", "application/x-gzip", "application/octet-stream"];

function caller(request: FastifyRequest): User {
  const user = request.user;
  if (user === undefined) throw new Error("the authentication hook did not run");
  return user;
}

/** The project's FHIR version and packages, from its settings only. */
async function settingsOf(
  db: Db,
  projectId: string,
): Promise<{ fhirVersion: string; packages: ProjectPackage[] }> {
  const row = await db
    .selectFrom("projects")
    .select("settings")
    .where("id", "=", projectId)
    .executeTakeFirst();
  if (row === undefined) throw notFound(`no project ${projectId}`);
  const { fhirVersion, packages } = row.settings as { fhirVersion?: unknown; packages?: unknown };
  return {
    fhirVersion: typeof fhirVersion === "string" ? fhirVersion : "",
    packages: Array.isArray(packages) ? (packages as ProjectPackage[]) : [],
  };
}

/** A package that cannot be found, downloaded or read: the project's definitions are unavailable. */
function packageProblem(error: unknown): unknown {
  if (error instanceof PackageConflictError)
    return new ProblemError({
      code: "package-conflict",
      status: 409,
      title: "The package was already uploaded",
      detail: error.message,
    });
  if (error instanceof PackageError)
    return new ProblemError({
      code: "fhir-packages-unavailable",
      status: 422,
      title: "The FHIR packages cannot be used",
      detail: error.message,
    });
  return error;
}

export function fhirRoutes(app: FastifyInstance, db: Db, store: FhirStore): void {
  const indexOf = async (projectId: string): Promise<ProjectIndex> => {
    const { fhirVersion, packages } = await settingsOf(db, projectId);
    try {
      return await store.indexFor(projectId, fhirVersion, packages);
    } catch (error) {
      throw packageProblem(error);
    }
  };

  app.get<{ Params: { p: string } }>(
    "/api/projects/:p/fhir-defs",
    {
      schema: {
        summary: "The project's FHIR definition index: its id, packages and left-out definitions",
      },
    },
    async (request) => {
      const { p } = request.params;
      await allow(db, p, caller(request), "read");
      return indexOf(p);
    },
  );

  app.get<{ Params: { p: string; indexId: string; "*": string } }>(
    "/api/projects/:p/fhir-defs/:indexId/*",
    { schema: { summary: "A file of the project's FHIR definition index (ADR-0013)" } },
    async (request, reply) => {
      const { p, indexId } = request.params;
      const file = request.params["*"];
      await allow(db, p, caller(request), "read");
      // Only the project's current index: an older id after a package change is 404, and the
      // browser asks for the new id.
      if ((await indexOf(p)).indexId !== indexId)
        throw notFound(`index ${indexId} is not the project's current FHIR definition index`);
      const text = await store.readIndexFile(indexId, file);
      if (text === undefined) throw notFound(`no file ${file} in index ${indexId}`);
      return reply
        .type("application/json; charset=utf-8")
        .header("cache-control", "private, max-age=31536000, immutable")
        .send(text);
    },
  );

  app.get<{ Params: { p: string } }>(
    "/api/projects/:p/fhir-packages",
    { schema: { summary: "The FHIR packages uploaded to the project" } },
    async (request) => {
      const { p } = request.params;
      await allow(db, p, caller(request), "read");
      await settingsOf(db, p);
      return { packages: await store.uploaded(p) };
    },
  );

  // The tarball's bytes as they are; the limit applies before they are read in full.
  app.addContentTypeParser(
    TARBALL_TYPES,
    { parseAs: "buffer", bodyLimit: MAX_UPLOAD_BYTES },
    (_request, body, done) => {
      done(null, body);
    },
  );

  app.post<{ Params: { p: string }; Body: Buffer }>(
    "/api/projects/:p/fhir-packages",
    {
      bodyLimit: MAX_UPLOAD_BYTES,
      schema: {
        summary: "Upload a FHIR package (.tgz) for the project (A1)",
        consumes: TARBALL_TYPES,
      },
    },
    async (request, reply) => {
      const { p } = request.params;
      await allow(db, p, caller(request), "manage");
      if (!Buffer.isBuffer(request.body))
        throw new ProblemError({
          code: "unsupported-media-type",
          status: 415,
          title: "Unsupported media type",
          detail: `send the package tarball as ${TARBALL_TYPES.join(", ")}`,
        });
      const { fhirVersion } = await settingsOf(db, p);
      try {
        const installed = await store.upload(p, fhirVersion, new Uint8Array(request.body));
        const { created, ...uploaded } = installed;
        return await reply.status(created ? 201 : 200).send(uploaded);
      } catch (error) {
        throw packageProblem(error);
      }
    },
  );

  app.delete<{ Params: { p: string; id: string; version: string } }>(
    "/api/projects/:p/fhir-packages/:id/:version",
    { schema: { summary: "Remove a FHIR package uploaded to the project" } },
    async (request, reply) => {
      const { p, id, version } = request.params;
      await allow(db, p, caller(request), "manage");
      await settingsOf(db, p);
      if (!(await store.removeUpload(p, id, version)))
        throw notFound(`no uploaded package ${id}#${version}`);
      return reply.status(204).send();
    },
  );
}
