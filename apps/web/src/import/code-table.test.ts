import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Column, type ProjectFile, applyChanges } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import mimic from "../../../../fixtures/fml-examples/mimic-iv-demo/project.json";
import {
  type CodeChoices,
  codeTableIssues,
  draftValueMap,
  isCanonical,
  mergedValues,
  proposeCodeColumns,
  proposedValueMapName,
  readCodeTable,
  updatedColumn,
} from "./code-table";
import { dictionaryColumns } from "./dictionary";
import { readDelimited } from "./text-file";

const SYSTEM = "http://mimic.mit.edu/fhir/mimic/CodeSystem/mimic-d-labitems";
const project = mimic as unknown as ProjectFile;
const labevents = project.sources.find((s) => s.name === "Labevents");
const fixtureItemid = labevents?.columns.find((c) => c.name === "itemid");
const fixtureMap = project.valueMaps.find((v) => v.name === "labItems");
const rows = readDelimited(
  readFileSync(
    resolve(
      import.meta.dirname,
      "../../../../fixtures/fml-examples/mimic-iv-demo/test-data/d_labitems.csv",
    ),
  ),
  { encoding: "utf-8", delimiter: "," },
);
const settings = { headerRow: 1, skipRows: 0 };

describe("code tables: MIMIC-IV d_labitems (module 5 done-when)", () => {
  if (labevents === undefined || fixtureItemid === undefined || fixtureMap === undefined)
    throw new Error("the MIMIC fixture changed");
  // itemid as a data-file import leaves it: an integer without allowed values.
  const bare: Column = { id: fixtureItemid.id, name: "itemid", dataType: "integer" };
  const columns = proposeCodeColumns(dictionaryColumns(rows, settings));
  const choices: CodeChoices = {
    sourceId: labevents.id,
    columnId: bare.id,
    mode: "merge",
    valueMap: true,
    valueMapName: proposedValueMapName("itemid"),
    valueMapTarget: "CodeableConcept",
    system: SYSTEM,
  };

  it("proposes the code and label columns", () => {
    expect(columns).toEqual({ code: 0, label: 1 });
  });

  it("imports d_labitems as the allowed values of itemid, as the fixture has them", () => {
    const read = readCodeTable(rows, settings, columns);
    expect(read.entries).toHaveLength(46);
    expect(codeTableIssues(read, columns, choices, bare, ["labItems"])).toEqual([
      { severity: "warning", code: "typeChanges", from: "integer" },
    ]);
    const { values, changes } = mergedValues(bare, read, "merge");
    expect(changes).toEqual({ added: 46, relabelled: 0, unchanged: 0, removed: 0 });
    const column = updatedColumn(bare, values);
    expect(column.dataType).toBe("categorical");
    expect(column.allowedValues).toEqual(fixtureItemid.allowedValues);
  });

  it("creates the draft value map the fixture's labItems map was written by hand as", () => {
    const read = readCodeTable(rows, settings, columns);
    const map = draftValueMap(read, choices, "vm_new_labitems", bare);
    expect(map).toMatchObject({
      name: "itemidCodes",
      target: "CodeableConcept",
      review: { status: "draft" },
    });
    expect(map.entries.map((e) => [e.sourceValue, e.target])).toEqual(
      fixtureMap.entries.map((e) => [e.sourceValue, e.target]),
    );
    // Both fit the project: the column updated and the map added.
    const applied = applyChanges(project, [
      {
        op: "update",
        kind: "column",
        id: bare.id,
        value: updatedColumn(bare, mergedValues(bare, read, "merge").values),
      },
      { op: "create", kind: "valueMap", value: map },
    ]);
    expect(applied.ok).toBe(true);
  });
});

describe("code-table rules", () => {
  const target: Column = {
    id: "col_status",
    name: "status",
    dataType: "categorical",
    allowedValues: [
      { code: "A", label: "Old A", description: "kept" },
      { code: "Z", label: "Only here" },
    ],
  };
  const table = [
    ["code", "display", "system"],
    ["A", "Active", "http://example.org/cs"],
    ["B", "", "http://example.org/cs"],
    ["", "no code", ""],
    ["A", "Active again", "http://example.org/cs"],
    ["C", "Closed", "not a url"],
  ];
  const columns = proposeCodeColumns(dictionaryColumns(table, settings));
  const read = readCodeTable(table, settings, columns);

  it("keeps each code once and reports empty, repeated and conflicting rows", () => {
    expect(columns).toEqual({ code: 0, label: 1, system: 2 });
    expect(read.entries.map((e) => e.code)).toEqual(["A", "B", "C"]);
    expect(read).toMatchObject({ emptyCodes: 1, repeated: 1, conflicting: ["A"] });
  });

  it("merges or replaces the allowed values, keeping descriptions", () => {
    const merged = mergedValues(target, read, "merge");
    expect(merged.values).toEqual([
      { code: "A", label: "Active", description: "kept" },
      { code: "Z", label: "Only here" },
      { code: "B" },
      { code: "C", label: "Closed" },
    ]);
    expect(merged.changes).toEqual({ added: 2, relabelled: 1, unchanged: 0, removed: 0 });
    const replaced = mergedValues(target, read, "replace");
    expect(replaced.values.map((v) => v.code)).toEqual(["A", "B", "C"]);
    expect(replaced.changes.removed).toBe(1);
  });

  it("checks the value map's name and code systems", () => {
    const base: CodeChoices = {
      sourceId: "s",
      columnId: target.id,
      mode: "merge",
      valueMap: true,
      valueMapName: "Status",
      valueMapTarget: "Coding",
      system: "",
    };
    const codes = (c: CodeChoices, t: Column | null = target, cols = columns) =>
      codeTableIssues(read, cols, c, t ?? undefined, ["statusCodes"]).map((i) => i.code);
    expect(codes(base)).toEqual([
      "systemInvalid",
      "valueMapNameInvalid",
      "emptyCodes",
      "repeatedCodes",
      "conflictingLabels",
    ]);
    const noSystemColumn = { code: 0, label: 1 };
    expect(codes({ ...base, valueMapName: "statusCodes" }, target, noSystemColumn)).toContain(
      "systemMissing",
    );
    expect(
      codes({ ...base, valueMapName: "statusCodes", system: "x y" }, target, noSystemColumn),
    ).toContain("systemInvalid");
    expect(
      codes(
        { ...base, valueMapName: "statusCodes", system: "urn:oid:1.2.3" },
        target,
        noSystemColumn,
      ),
    ).toContain("valueMapNameTaken");
    expect(codes({ ...base, valueMap: false }, null)).toContain("targetMissing");
    expect(codes({ ...base, valueMap: false }, target, {})).toContain("codeColumnMissing");
  });

  it("names value maps and recognises canonical URLs", () => {
    expect(proposedValueMapName("lab_item ID")).toBe("labItemIdCodes");
    expect(proposedValueMapName("1st")).toBe("codes1stCodes");
    expect(isCanonical("http://loinc.org")).toBe(true);
    expect(isCanonical("urn:oid:2.16.840.1")).toBe(true);
    expect(isCanonical("loinc")).toBe(false);
  });
});
