/**
 * The validation, verification and export routes on PostgreSQL, with the real core packages
 * (FHIR_CORE_PACKAGES=1, as in the Unit tests job).
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ProjectFile, parseProject, serializeProject } from "@cindermed/model";
import type { FastifyInstance, InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import type { Db } from "../db/connect.js";
import { fhirStore } from "../fhir/store.js";
import { coreDataDir, corePackages } from "../test-support/fhir-data.js";
import { testAuthenticate, testDb, withDatabase } from "../test-support/test-db.js";
import { safeFileName } from "./routes.js";

const FIXTURES = resolve(import.meta.dirname, "../../../../fixtures/fml-examples");
const metastra = (() => {
  const parsed = parseProject(readFileSync(join(FIXTURES, "metastra/project.json"), "utf8"));
  if (parsed.project === undefined) throw new Error("metastra is not valid");
  return parsed.project;
})();

describe("download file names", () => {
  it("keep letters, digits, dot, dash and underscore only", () => {
    expect(safeFileName("metastra-mapping-1.0.0.zip")).toBe("metastra-mapping-1.0.0.zip");
    expect(safeFileName('a"b c/d.zip')).toBe("a_b_c_d.zip");
    expect(safeFileName(".hidden")).toBe("_.hidden");
    expect(safeFileName("")).toBe("_");
  });
});

describe.skipIf(!withDatabase || !corePackages)(
  "validation, verification and export routes",
  () => {
    let app: FastifyInstance;
    let bare: FastifyInstance;
    let db: Db;
    let drop: () => Promise<void>;
    let data: { dir: string; remove: () => Promise<void> };

    beforeAll(async () => {
      ({ db, drop } = await testDb());
      data = await coreDataDir();
      app = await buildApp({
        version: "9.9.9",
        db,
        authenticate: testAuthenticate,
        fhir: fhirStore({ dataDir: data.dir, offline: true }),
      });
      // The same database, without a FHIR package store.
      bare = await buildApp({ version: "9.9.9", db, authenticate: testAuthenticate });
    });
    afterAll(async () => {
      await app.close();
      await bare.close();
      await drop();
      await data.remove();
    });

    const as = (who: string, options: InjectOptions, on: FastifyInstance = app) =>
      on.inject({ ...options, headers: { ...options.headers, "x-test-user": who } });
    let counter = 0;
    /** A project imported by ada, with cy as reviewer, dee as engineer and eve as viewer. */
    const imported = async (project: ProjectFile = metastra): Promise<string> => {
      counter += 1;
      const id = `prj_export${String(counter).padStart(2, "0")}`;
      const created = await as("ada", {
        method: "POST",
        url: "/api/projects:import",
        payload: { ...project, project: { ...project.project, id } },
      });
      expect(created.statusCode).toBe(201);
      for (const [who, role] of [
        ["cy", "reviewer"],
        ["dee", "engineer"],
        ["eve", "viewer"],
      ] as const) {
        const { user } = (await as(who, { method: "GET", url: "/api/me" })).json<{
          user: { id: string };
        }>();
        await db
          .insertInto("project_members")
          .values({ project_id: id, user_id: user.id, role })
          .execute();
      }
      return id;
    };
    const verify = (who: string, p: string, payload: object = {}) =>
      as(who, { method: "POST", url: `/api/projects/${p}/verify`, payload });
    const exportAs = (who: string, p: string, payload: object, on: FastifyInstance = app) =>
      as(who, { method: "POST", url: `/api/projects/${p}/exports`, payload }, on);

    it("validates the project at every level, FHIR included, for any member", async () => {
      const p = await imported();
      const issues = await as("eve", { method: "GET", url: `/api/projects/${p}/issues` });
      expect(issues.statusCode).toBe(200);
      expect(issues.json()).toMatchObject({
        fhir: { kind: "checked", fhirVersion: "4.0.1" },
        errors: 0,
      });
    }, 120_000);

    it("verifies the FML, and shows it only to the roles of the FML view", async () => {
      const p = await imported();
      const owner = await verify("ada", p, { packageVersion: "1.2.3" });
      expect(owner.statusCode).toBe(200);
      const body = owner.json<{
        ok: boolean;
        package: { version: string };
        grammar: { result: string };
        tables: { source: string; fml?: string }[];
      }>();
      expect(body).toMatchObject({
        ok: true,
        package: { version: "1.2.3" },
        grammar: { result: "passed" },
      });
      expect(body.tables.map((t) => t.source)).toEqual(["FirstOverview"]);
      expect(body.tables[0]?.fml).toBe(
        readFileSync(join(FIXTURES, "metastra/FirstOverview.map"), "utf8"),
      );
      const engineer = (await verify("dee", p)).json<{
        tables: { fml?: string; rules?: unknown[] }[];
      }>();
      expect(engineer.tables[0]?.fml).toBeDefined();
      expect(engineer.tables[0]?.rules?.length).toBeGreaterThan(0);
      const reviewer = await verify("cy", p);
      expect(reviewer.statusCode).toBe(200);
      const hidden = reviewer.json<{ tables: { fml?: string; rules?: unknown[] }[] }>().tables[0];
      expect(hidden?.fml).toBeUndefined();
      expect(hidden?.rules).toBeUndefined();
      expect((await verify("eve", p)).statusCode).toBe(403);
      expect((await verify("ada", p, { packageVersion: "one" })).statusCode).toBe(400);
    }, 120_000);

    it("downloads the FML package, the mapping table and the project file", async () => {
      const p = await imported();
      const fml = await exportAs("cy", p, { format: "fml", packageVersion: "1.0.0" });
      expect(fml.statusCode).toBe(200);
      expect(fml.headers["content-type"]).toBe("application/zip");
      expect(fml.headers["content-disposition"]).toBe(
        'attachment; filename="metastra-mapping-1.0.0.zip"',
      );
      expect([...fml.rawPayload.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);

      const csv = await exportAs("cy", p, { format: "csv", delimiter: ";" });
      expect(csv.statusCode).toBe(200);
      expect(csv.headers["content-disposition"]).toBe(
        'attachment; filename="metastra-mapping-table.zip"',
      );
      expect((await exportAs("cy", p, { format: "csv", delimiter: "x" })).statusCode).toBe(400);

      const xlsx = await exportAs("cy", p, { format: "xlsx" });
      expect(xlsx.statusCode).toBe(200);
      expect(xlsx.headers["content-type"]).toBe(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );

      const json = await exportAs("cy", p, { format: "json" });
      expect(json.statusCode).toBe(200);
      expect(json.headers["content-disposition"]).toBe(`attachment; filename="${p}.json"`);
      expect(json.body).toBe(
        serializeProject({ ...metastra, project: { ...metastra.project, id: p } }),
      );

      for (const format of ["fml", "csv", "xlsx", "json"])
        expect((await exportAs("eve", p, { format })).statusCode).toBe(403);
      expect((await exportAs("ada", p, { format: "pdf" })).statusCode).toBe(400);
    }, 120_000);

    it("blocks the FML package and the verification on errors, with the results", async () => {
      const row = metastra.mappings[0];
      const patient = metastra.instances.find((i) => i.resourceType === "Patient");
      if (row === undefined || patient === undefined) throw new Error("unexpected fixture");
      const p = await imported({
        ...metastra,
        mappings: [{ ...row, instanceId: patient.id, path: "name" }, ...metastra.mappings.slice(1)],
      });
      const fml = await exportAs("ada", p, { format: "fml" });
      expect(fml.statusCode).toBe(422);
      const problem = fml.json<{ code: string; results: { severity: string; id?: string }[] }>();
      expect(problem.code).toBe("export-blocked");
      expect(problem.results.some((r) => r.severity === "error" && r.id === row.id)).toBe(true);
      const verified = (await verify("ada", p)).json<{ ok: boolean; results: unknown[] }>();
      expect(verified.ok).toBe(false);
      expect(verified.results.length).toBeGreaterThan(0);
      // The mapping table is still written: its Issues column lists the errors.
      expect((await exportAs("ada", p, { format: "xlsx" })).statusCode).toBe(200);
    }, 120_000);

    it("says the FHIR definitions are unavailable on a server without a package store", async () => {
      const p = await imported();
      const fml = await exportAs("ada", p, { format: "fml" }, bare);
      expect(fml.statusCode).toBe(422);
      expect(fml.json()).toMatchObject({ code: "fhir-definitions-unavailable" });
      const issues = await as("ada", { method: "GET", url: `/api/projects/${p}/issues` }, bare);
      expect(issues.json()).toMatchObject({ fhir: { kind: "unavailable" } });
      expect((await exportAs("ada", p, { format: "json" }, bare)).statusCode).toBe(200);
    }, 120_000);
  },
);
