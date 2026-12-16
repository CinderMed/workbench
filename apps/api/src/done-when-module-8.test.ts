/**
 * The "done when" of module 8 (specification, "Incremental module plan"; v0.9.0), the part on the
 * API and its database: a LOINC code searched through the API is assigned in a map of 1,500
 * entries, and its display is verified when the map is saved (E2, E4). The terminology service
 * is the real one of @cindermed/terminology (BioPortal for the search, the LOINC FHIR server for
 * the lookup), answered by recorded synthetic responses: CI never calls a terminology server.
 *
 * The browser half (1,200 entries imported from a CSV file, the rest marked absent, the code
 * assigned from the search panel) is apps/web/src/done-when-module-8.test.tsx.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ProjectFile, type ValueMap, checkIntegrity, parseProject } from "@cindermed/model";
import { LOINC, terminologyFromConfig } from "@cindermed/terminology";
import type { FastifyInstance, InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { testAuthenticate, testDb, withDatabase } from "./test-support/test-db.js";

const RECORDINGS = resolve(import.meta.dirname, "../../../packages/terminology/src/recordings");
const recording = (name: string) => readFileSync(join(RECORDINGS, `${name}.json`), "utf8");
const ITEMS = Array.from({ length: 1500 }, (_, i) => String(50000 + i));
const HEMOGLOBIN = "Hemoglobin [Mass/volume] in Blood";

/** The answers of BioPortal and of the LOINC FHIR server, by URL; anything else is down. */
const recorded = (url: string): Promise<Response> => {
  if (url.includes("/search?"))
    return Promise.resolve(new Response(recording("bioportal-search"), { status: 200 }));
  if (url.includes("$lookup"))
    return Promise.resolve(
      url.includes("code=718-7")
        ? new Response(recording("fhir-lookup"), { status: 200 })
        : new Response(recording("fhir-not-found"), { status: 404 }),
    );
  return Promise.reject(new TypeError("fetch failed"));
};

function labProject(): ProjectFile {
  const text = JSON.stringify({
    formatVersion: "1.5.0",
    project: {
      id: "prj_lab001",
      name: "Lab",
      fhirVersion: "4.0.1",
      canonicalBase: "https://cindermed.org/fhir/lab",
    },
    sources: [
      {
        id: "src_lab001",
        name: "labevents",
        columns: [
          {
            id: "col_item01",
            name: "itemid",
            dataType: "categorical",
            allowedValues: ITEMS.map((code) => ({ code })),
          },
        ],
      },
    ],
    instances: [
      {
        id: "ins_obs001",
        resourceType: "Observation",
        index: 0,
        sourceId: "src_lab001",
        multiplicity: { kind: "perRow" },
      },
    ],
    mappings: [
      {
        id: "map_item01",
        code: "R-001",
        columnId: "col_item01",
        instanceId: "ins_obs001",
        path: "code",
        transform: { kind: "valueMap", valueMapId: "vm_lab001" },
      },
    ],
    valueMaps: [
      {
        id: "vm_lab001",
        name: "labItems",
        target: "CodeableConcept",
        entries: ITEMS.map((sourceValue) => ({ sourceValue, action: { kind: "absent" } })),
      },
    ],
  });
  const parsed = parseProject(text).project;
  if (parsed === undefined) throw new Error("not a project");
  return parsed;
}

describe.skipIf(!withDatabase)("module 8 done-when, on the API (v0.9.0)", () => {
  let app: FastifyInstance;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    const service = terminologyFromConfig({
      bioportalApiKey: "synthetic-test-key",
      loinc: { username: "synthetic", password: "synthetic" },
      fetch: recorded,
    });
    if (service === undefined) throw new Error("no terminology service");
    const test = await testDb();
    drop = test.drop;
    app = await buildApp({
      version: "0.0.0",
      db: test.db,
      authenticate: testAuthenticate,
      terminology: service,
    });
  });
  afterAll(async () => {
    await app.close();
    await drop();
  });

  const as = (options: InjectOptions) =>
    app.inject({ ...options, headers: { ...options.headers, "x-test-user": "ada" } });

  it("verifies the display of a LOINC code searched and assigned in a map of 1,500 entries", async () => {
    const imported = await as({
      method: "POST",
      url: "/api/projects:import",
      payload: labProject(),
    });
    expect(imported.statusCode).toBe(201);
    const { id } = imported.json<{ id: string }>();

    // E2: the search, through the API.
    const search = await as({
      url: `/api/terminology/search?q=hemoglobin&system=${encodeURIComponent(LOINC)}`,
    });
    expect(search.statusCode).toBe(200);
    const [found] = search.json<{ results: { system: string; code: string; display?: string }[] }>()
      .results;
    expect(found).toEqual({ system: LOINC, code: "718-7", display: HEMOGLOBIN });
    if (found === undefined) throw new Error("nothing found");

    // Assigned to the first entry, as the editor saves it (a code from the search: no status).
    const read = async () => {
      const response = await as({ url: `/api/projects/${id}/entities/valueMap/vm_lab001` });
      return response.json<{ value: ValueMap; version: string }>();
    };
    const save = async (display: string) => {
      const current = await read();
      const [first, ...rest] = current.value.entries;
      const value: ValueMap = {
        ...current.value,
        entries: [
          {
            ...first,
            sourceValue: "50000",
            target: { system: found.system, code: found.code, display },
            action: { kind: "use" },
          },
          ...rest,
        ],
      };
      const response = await as({
        method: "POST",
        url: `/api/projects/${id}/entities:batch`,
        payload: {
          changes: [
            {
              op: "update",
              kind: "valueMap",
              id: "vm_lab001",
              value,
              readVersion: current.version,
            },
          ],
        },
      });
      expect(response.statusCode).toBe(200);
      return (await read()).value;
    };

    // E4: verified on save, with the version of the server; the 1,499 other entries as they were.
    const verified = await save(HEMOGLOBIN);
    expect(verified.entries).toHaveLength(ITEMS.length);
    expect(verified.entries[0].target).toMatchObject({
      system: LOINC,
      code: "718-7",
      display: HEMOGLOBIN,
      version: "2.81",
      verification: { status: "verified" },
    });
    expect(verified.entries[1]).toEqual({ sourceValue: "50001", action: { kind: "absent" } });

    // A display that is not the server's is re-checked and reported (rule 11, a warning).
    const mismatch = await save("Haemoglobin");
    expect(mismatch.entries[0].target).toMatchObject({
      display: "Haemoglobin",
      verification: { status: "displayMismatch", serverDisplay: HEMOGLOBIN },
    });
    const exported = await as({
      method: "POST",
      url: `/api/projects/${id}/exports`,
      payload: { format: "json" },
    });
    const project = parseProject(exported.body).project;
    if (project === undefined) throw new Error("export is not a project");
    expect(
      checkIntegrity(project)
        .filter((r) => r.code.startsWith("TERMINOLOGY_") || r.code.startsWith("VALUE_MAP_"))
        .map((r) => [r.severity, r.code, r.id, r.field]),
    ).toEqual([["warning", "TERMINOLOGY_DISPLAY_MISMATCH", "vm_lab001", "entries.0.target"]]);
  });
});
