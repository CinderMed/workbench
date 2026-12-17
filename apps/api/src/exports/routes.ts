/**
 * Validation, verification and export routes (#276; specification, "REST API" and "Export and
 * verification pipeline"; G7, G10, H1, H3):
 *
 * - `GET /api/projects/{p}/issues`: full validation, FHIR level included.
 * - `POST /api/projects/{p}/verify`: FML generation and grammar check without a download; the FML
 *   of each table, with the lines each rule and mapping row wrote, only for the roles that may see
 *   the FML view (G6).
 * - `POST /api/projects/{p}/exports`: a download, `fml` (the package zip), `csv` (the mapping
 *   table, a zip of one file per sheet), `xlsx` (the mapping table) or `json` (the project file).
 *
 * The FML package and the verification are blocked by errors, with the results in the problem.
 * The mapping table and the project file are written whatever the findings: the mapping table
 * lists them in its Issues column, and the project file is the project as it is.
 */
import { serializeProject, type ProjectFile } from "@cindermed/model";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { User } from "../auth.js";
import type { Db } from "../db/connect.js";
import type { FhirStore } from "../fhir/store.js";
import { allow, can } from "../permissions.js";
import { ProblemError, notFound } from "../problem.js";
import { loadProject } from "../projects/repository.js";
import {
  CSV_DELIMITERS,
  type CsvDelimiter,
  type Download,
  type PackageRequest,
  fmlPackage,
  fullValidation,
  mappingTable,
  projectDefinitions,
  verify,
} from "./pipeline.js";

export interface ExportRouteOptions {
  /** The projects' FHIR definitions. Without it, the FHIR level and the FML package are unavailable. */
  readonly fhir?: FhirStore;
  /** The API's version, written in the package manifest as its generator's. */
  readonly version: string;
  /** The clock, for the date of a package or workbook. */
  readonly now?: () => Date;
}

const FORMATS = ["fml", "csv", "xlsx", "json"] as const;
type Format = (typeof FORMATS)[number];
const SEMVER = "^\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.-]+)?(\\+[0-9A-Za-z.-]+)?$";

function caller(request: FastifyRequest): User {
  const user = request.user;
  if (user === undefined) throw new Error("the authentication hook did not run");
  return user;
}

/** ISO 8601 in UTC, to the second. */
const isoSecond = (date: Date): string => `${date.toISOString().slice(0, 19)}Z`;

/** A file name safe in a `content-disposition` header: letters, digits, dot, dash, underscore. */
export function safeFileName(name: string): string {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, "_");
  return safe.length === 0 || safe.startsWith(".") ? `_${safe}` : safe;
}

function send(reply: FastifyReply, download: Download): FastifyReply {
  return reply
    .type(download.mediaType)
    .header("content-disposition", `attachment; filename="${safeFileName(download.fileName)}"`)
    .send(Buffer.from(download.bytes));
}

const blocked = (results: unknown): ProblemError =>
  new ProblemError({
    code: "export-blocked",
    status: 422,
    title: "The project has errors",
    detail: "Fix the errors in the results before verifying or exporting the FML package.",
    results,
  });

const unavailable = (message: string): ProblemError =>
  new ProblemError({
    code: "fhir-definitions-unavailable",
    status: 422,
    title: "The FHIR definitions cannot be used",
    detail: `The FML package needs the project's FHIR definitions: ${message}`,
  });

export function exportRoutes(app: FastifyInstance, db: Db, options: ExportRouteOptions): void {
  const now = options.now ?? (() => new Date());
  const writer = { name: "cindermed-api", version: options.version };

  async function project(p: string): Promise<ProjectFile> {
    const stored = await loadProject(db, p);
    if (stored === undefined) throw notFound(`no project ${p}`);
    return stored.file;
  }

  /** The project's definitions, or a message saying why they cannot be used. */
  async function definitions(p: string, file: ProjectFile) {
    const store = options.fhir;
    if (store === undefined) return { message: "this server has no FHIR package store" };
    try {
      const index = await store.indexFor(p, file.project.fhirVersion, file.project.packages ?? []);
      const read = async (name: string): Promise<string> => {
        const text = await store.readIndexFile(index.indexId, name);
        if (text === undefined) throw new Error(`no file ${name} in the index`);
        return text;
      };
      return await projectDefinitions(file, {
        manifest: JSON.parse(await read("index.json")),
        fetch: read,
      });
    } catch (error) {
      return { message: error instanceof Error ? error.message : "the index cannot be built" };
    }
  }

  async function checkedDefinitions(p: string, file: ProjectFile) {
    const defs = await definitions(p, file);
    if ("message" in defs) throw unavailable(defs.message);
    return defs;
  }

  app.get<{ Params: { p: string } }>(
    "/api/projects/:p/issues",
    {
      schema: {
        summary: "Full validation of the project: schema, integrity, quality and FHIR checks",
      },
    },
    async (request) => {
      const { p } = request.params;
      await allow(db, p, caller(request), "read");
      const file = await project(p);
      return fullValidation(file, () => definitions(p, file));
    },
  );

  app.post<{ Params: { p: string }; Body: { packageVersion?: string } | undefined }>(
    "/api/projects/:p/verify",
    {
      schema: {
        summary: "Generate the FML of every table and check it against the official grammar (G10)",
        body: {
          type: ["object", "null"],
          properties: { packageVersion: { type: "string", pattern: SEMVER, maxLength: 128 } },
          additionalProperties: false,
        },
      },
    },
    async (request) => {
      const { p } = request.params;
      const role = await allow(db, p, caller(request), "export");
      const file = await project(p);
      const defs = await checkedDefinitions(p, file);
      const packageVersion = request.body?.packageVersion;
      const result = verify(file, defs, {
        createdAt: isoSecond(now()),
        ...(packageVersion === undefined ? {} : { packageVersion }),
        writer,
      });
      if (!result.ok) return { ok: false, results: result.results };
      // The FML itself only for the roles of the FML view (G6, "Permissions").
      const fmlView = can(role, "expert");
      return {
        ...result,
        tables: result.tables.map(({ fml, rules, ...table }) =>
          fmlView ? { ...table, fml, rules } : table,
        ),
      };
    },
  );

  app.post<{
    Params: { p: string };
    Body: { format: Format; packageVersion?: string; delimiter?: CsvDelimiter };
  }>(
    "/api/projects/:p/exports",
    {
      schema: {
        summary: "Export the project: FML package, mapping table (CSV or XLSX) or project file",
        body: {
          type: "object",
          required: ["format"],
          properties: {
            format: { type: "string", enum: FORMATS },
            packageVersion: { type: "string", pattern: SEMVER, maxLength: 128 },
            delimiter: { type: "string", enum: CSV_DELIMITERS },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const { p } = request.params;
      await allow(db, p, caller(request), "export");
      const file = await project(p);
      const { format, packageVersion, delimiter } = request.body;
      const createdAt = isoSecond(now());
      switch (format) {
        case "json":
          return send(reply, {
            fileName: `${p}.json`,
            mediaType: "application/json",
            bytes: new TextEncoder().encode(serializeProject(file)),
          });
        case "csv":
        case "xlsx": {
          const issues = await fullValidation(file, () => definitions(p, file));
          return send(
            reply,
            mappingTable(file, issues.results, format, {
              createdAt,
              ...(delimiter === undefined ? {} : { delimiter }),
            }),
          );
        }
        case "fml": {
          const defs = await checkedDefinitions(p, file);
          const request: PackageRequest = {
            createdAt,
            ...(packageVersion === undefined ? {} : { packageVersion }),
            writer,
          };
          const result = fmlPackage(file, defs, request);
          if (!result.ok) throw blocked(result.results);
          return send(reply, result.download);
        }
      }
    },
  );
}
