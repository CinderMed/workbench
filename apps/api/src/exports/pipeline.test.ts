/**
 * The export pipeline of the API on the verified examples, with the real core packages
 * (FHIR_CORE_PACKAGES=1): definitions opened from the project's index with only the documents the
 * project needs, as the API and the browser open them, give the artifacts committed in fixtures/.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ProjectFile, parseProject } from "@cindermed/model";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type FhirStore, fhirStore } from "../fhir/store.js";
import { coreDataDir, corePackages } from "../test-support/fhir-data.js";
import {
  CSV_FILES,
  fmlPackage,
  fullValidation,
  mappingTable,
  projectDefinitions,
  ruleSpans,
  verify,
} from "./pipeline.js";

const FIXTURES = resolve(import.meta.dirname, "../../../../fixtures/fml-examples");
const EXAMPLES = readdirSync(FIXTURES, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((name) => {
    try {
      readFileSync(join(FIXTURES, name, "manifest.json"));
      return true;
    } catch {
      return false;
    }
  })
  .sort();

function fixtureProject(name: string): ProjectFile {
  const parsed = parseProject(readFileSync(join(FIXTURES, name, "project.json"), "utf8"));
  if (parsed.project === undefined) throw new Error(`${name} does not parse`);
  return parsed.project;
}

const writer = { name: "cindermed-api", version: "0.0.0-test" };
const createdAt = "2026-12-16T10:00:00Z";

describe.runIf(corePackages)("the API export pipeline on the verified examples", () => {
  let data: { dir: string; remove: () => Promise<void> };
  let store: FhirStore;

  beforeAll(async () => {
    data = await coreDataDir();
    store = fhirStore({ dataDir: data.dir, offline: true });
  });
  afterAll(async () => {
    await data.remove();
  });

  async function definitionsOf(project: ProjectFile) {
    const index = await store.indexFor(
      project.project.id,
      project.project.fhirVersion,
      project.project.packages ?? [],
    );
    const read = async (file: string) => {
      const text = await store.readIndexFile(index.indexId, file);
      if (text === undefined) throw new Error(`no ${file}`);
      return text;
    };
    const defs = await projectDefinitions(project, {
      manifest: JSON.parse(await read("index.json")),
      fetch: read,
    });
    if ("message" in defs) throw new Error(defs.message);
    return defs;
  }

  it("finds the examples", () => {
    expect(EXAMPLES).toEqual(
      expect.arrayContaining(["metastra", "motu", "mimic-iv-demo", "r5-visit"]),
    );
  });

  it.each(EXAMPLES)(
    "exports %s with the committed artifacts, from the project's own index",
    async (name) => {
      const project = fixtureProject(name);
      const defs = await definitionsOf(project);
      const issues = await fullValidation(project, () => Promise.resolve(defs));
      expect(issues.fhir.kind).toBe("checked");
      expect(issues.errors).toBe(0);

      const result = fmlPackage(project, defs, { createdAt, packageVersion: "0.1.0", writer });
      if (!result.ok) throw new Error(JSON.stringify(result.results));
      expect(result.download.fileName).toBe(
        `${project.project.name.toLowerCase()}-mapping-0.1.0.zip`,
      );
      expect(result.download.mediaType).toBe("application/zip");
      const decoder = new TextDecoder();
      const committed = readdirSync(join(FIXTURES, name)).filter((file) =>
        /^(.+\.map|(StructureMap|StructureDefinition|ConceptMap)-.+\.json)$/.test(file),
      );
      expect(committed.length).toBeGreaterThan(0);
      for (const file of committed) {
        const bytes = result.files.get(file);
        expect(bytes, file).toBeDefined();
        const expected = readFileSync(join(FIXTURES, name, file), "utf8");
        // The committed JSON artifacts are formatted by the HL7 tools: compared as JSON.
        if (file.endsWith(".json"))
          expect(JSON.parse(decoder.decode(bytes)), file).toEqual(JSON.parse(expected));
        else expect(decoder.decode(bytes), file).toBe(expected);
      }

      const verified = verify(project, defs, { createdAt, packageVersion: "0.1.0", writer });
      if (!verified.ok) throw new Error(JSON.stringify(verified.results));
      expect(verified.grammar.result).toBe("passed");
      const rows = new Set(project.mappings.map((m) => m.id));
      for (const table of verified.tables) {
        expect(table.fml).toBe(readFileSync(join(FIXTURES, name, `${table.source}.map`), "utf8"));
        // The FML view's links: every span is inside the map and its row is a row of the project.
        const lines = table.fml.split("\n").length - 1;
        expect(table.rules.length).toBeGreaterThan(0);
        for (const span of table.rules) {
          expect(span.from).toBeGreaterThanOrEqual(1);
          expect(span.to).toBeLessThanOrEqual(lines);
          if (span.mappingId !== undefined) expect(rows.has(span.mappingId), span.rule).toBe(true);
        }
      }
    },
    120_000,
  );

  it("blocks the package and the verification on a FHIR error, with the result on its row", async () => {
    const project = fixtureProject("metastra");
    const row = project.mappings[0];
    if (row === undefined) throw new Error("no row");
    const patient = project.instances.find((i) => i.resourceType === "Patient");
    if (patient === undefined) throw new Error("no Patient role");
    const bad: ProjectFile = {
      ...project,
      mappings: [{ ...row, instanceId: patient.id, path: "name" }, ...project.mappings.slice(1)],
    };
    const defs = await definitionsOf(bad);
    const issues = await fullValidation(bad, () => Promise.resolve(defs));
    expect(issues.errors).toBeGreaterThan(0);
    const blocked = fmlPackage(bad, defs, { createdAt, writer });
    expect(blocked.ok).toBe(false);
    const verified = verify(bad, defs, { createdAt, writer });
    expect(verified.ok).toBe(false);
    if (verified.ok) return;
    expect(verified.results.some((r) => r.severity === "error" && r.id === row.id)).toBe(true);
  }, 120_000);
});

describe("rule spans", () => {
  it("group consecutive lines of the same rule, with their row", () => {
    // Rule names are branded in @cindermed/fml: plain strings here.
    const lines = [
      null,
      { rule: "R-010", mappingId: "map_a" },
      { rule: "R-010", mappingId: "map_a" },
      { rule: "R-010-unit-1", mappingId: "map_a" },
      { rule: "R-010", mappingId: "map_a" },
      null,
      { rule: "entry" },
    ] as unknown as Parameters<typeof ruleSpans>[0];
    expect(ruleSpans(lines)).toEqual([
      { from: 2, to: 3, rule: "R-010", mappingId: "map_a" },
      { from: 4, to: 4, rule: "R-010-unit-1", mappingId: "map_a" },
      { from: 5, to: 5, rule: "R-010", mappingId: "map_a" },
      { from: 7, to: 7, rule: "entry" },
    ]);
  });
});

describe("the mapping table download", () => {
  const project = fixtureProject("motu");

  it("writes a zip of one CSV file per sheet, with the delimiter asked for", () => {
    const csv = mappingTable(project, [], "csv", { createdAt, delimiter: ";" });
    expect(csv.fileName).toBe("motu-mapping-table.zip");
    expect(csv.mediaType).toBe("application/zip");
    const text = new TextDecoder("latin1").decode(csv.bytes);
    for (const file of Object.values(CSV_FILES)) expect(text).toContain(file);
    // Deterministic: the same project and date give the same bytes.
    expect(mappingTable(project, [], "csv", { createdAt, delimiter: ";" }).bytes).toEqual(
      csv.bytes,
    );
  });

  it("writes one XLSX workbook", () => {
    const xlsx = mappingTable(project, [], "xlsx", { createdAt });
    expect(xlsx.fileName).toBe("motu-mapping-table.xlsx");
    expect(xlsx.mediaType).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    // A zip (PK\x03\x04).
    expect([...xlsx.bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });
});

describe("full validation without definitions", () => {
  it("reports the FHIR level as unavailable, with the other levels' results", async () => {
    const issues = await fullValidation(fixtureProject("metastra"), () =>
      Promise.resolve({ message: "no store" }),
    );
    expect(issues.fhir).toEqual({ kind: "unavailable", message: "no store" });
    expect(issues.errors).toBe(0);
  });
});
