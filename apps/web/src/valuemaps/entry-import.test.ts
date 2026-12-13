import { type ProjectFile, type ValueMap, applyChanges, checkIntegrity } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import metastra from "../../../../fixtures/fml-examples/metastra/project.json";
import mimic from "../../../../fixtures/fml-examples/mimic-iv-demo/project.json";
import { mergeEntries, proposeEntryColumns, readEntries } from "./entry-import";
import {
  uncoveredValues,
  updateValueMap,
  valueMapCheck,
  valueMapDraft,
  valueMapOf,
  valueMapUses,
  withAbsent,
} from "./value-map-edit";

const metastraProject = () => structuredClone(metastra) as unknown as ProjectFile;
const mimicProject = () => structuredClone(mimic) as unknown as ProjectFile;
const mapNamed = (project: ProjectFile, name: string): ValueMap => {
  const found = project.valueMaps.find((v) => v.name === name);
  if (found === undefined) throw new Error(name);
  return found;
};
const LOINC = "http://loinc.org";

describe("reading entries from a file (E1b)", () => {
  it("proposes the columns from the headers", () => {
    expect(proposeEntryColumns(["itemid", "label", "system", "code", "display", "action"])).toEqual(
      { sourceValue: 0, sourceLabel: 1, system: 2, code: 3, display: 4, action: 5 },
    );
    expect(proposeEntryColumns(["Source value", "LOINC", "Term"])).toEqual({
      sourceValue: 0,
      code: 1,
      display: 2,
    });
    expect(proposeEntryColumns(["a", "b"])).toEqual({});
  });

  it("reads codes and actions, counts repeated rows once and reports what blocks", () => {
    const project = metastraProject();
    const rows = [
      ["value", "label", "code", "display", "action"],
      ["0", "no pain", "LA6111-4", "0", ""],
      ["1", "mild", "LA6112-2", "1", "use"],
      ["1", "mild", "LA6112-2", "1", "use"],
      ["", "", "", "", ""],
      ["2", "moderate", "", "", "skip"],
      ["3", "severe", "", "", "Absent"],
      ["-1", "unknown", "", "", "drop"],
      ["4", "worst", "", "", ""],
      ["5", "x", "LA1", "", ""],
      ["5", "y", "LA1", "", ""],
    ];
    const read = readEntries(
      project,
      rows,
      { sourceValue: 0, sourceLabel: 1, code: 2, display: 3, action: 4 },
      ` ${LOINC} `,
      "CodeableConcept",
    );
    expect(read.entries.map((e) => [e.row, e.draft.sourceValue, e.draft.action])).toEqual([
      [2, "0", "use"],
      [3, "1", "use"],
      [6, "2", "skipInstance"],
      [7, "3", "absent"],
      [9, "4", "use"],
      [10, "5", "use"],
    ]);
    expect(read.entries[0]?.draft).toMatchObject({ system: LOINC, code: "LA6111-4", display: "0" });
    expect(read.repeated).toBe(1);
    expect(read.issues).toEqual([
      { row: 8, issue: "actionUnknown" },
      { row: 9, issue: "codeMissing" },
    ]);
    expect(read.conflicts).toEqual([{ value: "5", rows: [10, 11] }]);
  });

  it("reads plain values for code and boolean maps, and needs a system for codings", () => {
    const project = metastraProject();
    const rows = [
      ["value", "code"],
      ["Female", "female"],
      ["Male", "male"],
    ];
    const read = readEntries(project, rows, { sourceValue: 0, code: 1 }, "", "code");
    expect(read.issues).toEqual([]);
    expect(read.entries.map((e) => e.draft.value)).toEqual(["female", "male"]);

    const bools = readEntries(project, rows, { sourceValue: 0, code: 1 }, "", "boolean");
    expect(bools.issues.map((i) => i.issue)).toEqual(["booleanInvalid", "booleanInvalid"]);

    const codings = readEntries(project, rows, { sourceValue: 0, code: 1 }, "", "Coding");
    expect(codings.issues.map((i) => i.issue)).toEqual(["systemMissing", "systemMissing"]);
  });
});

describe("merging imported entries (E1b)", () => {
  it("merges: same values replaced in place, new ones added, the others kept", () => {
    const project = metastraProject();
    const pain = mapNamed(project, "painLevel");
    const draft = valueMapDraft(pain);
    const rows = [
      ["value", "system", "code"],
      ["0", "http://snomed.info/sct", "373067005"],
      ["2", "http://snomed.info/sct", "6736007"],
      ["9", "http://snomed.info/sct", "24484000"],
    ];
    const read = readEntries(
      project,
      rows,
      { sourceValue: 0, system: 1, code: 2 },
      "",
      pain.target,
    );
    const imported = read.entries.map((e) => e.draft);
    const merged = mergeEntries(draft, imported, "merge");
    expect([merged.added, merged.changed, merged.kept, merged.removed]).toEqual([1, 2, 3, 0]);
    expect(merged.draft.entries.map((e) => e.sourceValue)).toEqual(["0", "1", "2", "3", "-1", "9"]);
    expect(merged.draft.entries[0]?.key).toBe(draft.entries[0]?.key);

    // An imported coding is not checked yet: no verification status, not `manual`.
    const saved = valueMapOf(merged.draft, pain.id, pain);
    expect(saved.entries[2]?.target).toEqual({ system: "http://snomed.info/sct", code: "6736007" });
    expect(saved.entries[1]).toBe(pain.entries[1]);

    const replaced = mergeEntries(draft, imported, "replace");
    expect([replaced.added, replaced.removed]).toEqual([3, 5]);
    expect(replaced.draft.entries.map((e) => e.sourceValue)).toEqual(["0", "2", "9"]);
  });

  it("finds nothing to change when the file holds the map's own entries", () => {
    const project = mimicProject();
    const labItems = mapNamed(project, "labItems");
    const rows = [
      ["itemid", "label", "system", "code", "display"],
      ...labItems.entries.map((e) => {
        const target = e.target as { system: string; code: string; display?: string };
        return [
          e.sourceValue,
          e.sourceLabel ?? "",
          target.system,
          target.code,
          target.display ?? "",
        ];
      }),
    ];
    const read = readEntries(
      project,
      rows,
      proposeEntryColumns(rows[0] ?? []),
      "",
      labItems.target,
    );
    expect(read.issues).toEqual([]);
    const merged = mergeEntries(
      valueMapDraft(labItems),
      read.entries.map((e) => e.draft),
      "merge",
    );
    expect([merged.added, merged.changed, merged.kept]).toEqual([0, 0, 46]);
    expect(valueMapOf(merged.draft, labItems.id, labItems)).toEqual(labItems);
  });

  it("imports more than 1,000 entries and marks the values they do not cover absent", () => {
    const project = metastraProject();
    const codes = Array.from({ length: 1500 }, (_, i) => String(100000 + i));
    const source = project.sources[0];
    const column = {
      id: "col_lab_item",
      name: "lab_item",
      dataType: "categorical" as const,
      allowedValues: codes.map((code) => ({ code, label: `Item ${code}` })),
    };
    source.columns.push(column);
    const map: ValueMap = {
      id: "vm_lab",
      name: "labItemCodes",
      target: "CodeableConcept",
      entries: [
        { sourceValue: "100000", target: { system: LOINC, code: "1-8" }, action: { kind: "use" } },
      ],
    };
    project.valueMaps.push(map);
    project.mappings.push({
      id: "map_lab",
      code: "R-099",
      columnId: column.id,
      instanceId: project.instances[0]?.id ?? "",
      path: "code",
      transform: { kind: "valueMap", valueMapId: map.id },
    });

    const rows = [
      ["code", "label", "loinc"],
      ...codes.slice(0, 1200).map((code, i) => [code, `Item ${code}`, `${String(1000 + i)}-0`]),
    ];
    const read = readEntries(
      project,
      rows,
      { sourceValue: 0, sourceLabel: 1, code: 2 },
      LOINC,
      "CodeableConcept",
    );
    expect(read.entries).toHaveLength(1200);
    expect(read.issues).toEqual([]);
    const merged = mergeEntries(
      valueMapDraft(map),
      read.entries.map((e) => e.draft),
      "merge",
    );
    expect(merged.draft.entries).toHaveLength(1200);

    const uses = valueMapUses(project, map.id);
    const uncovered = uncoveredValues(uses, merged.draft);
    expect(uncovered).toHaveLength(300);
    let n = 0;
    const complete = withAbsent(merged.draft, uncovered, () => `a${String(n++)}`);
    expect(uncoveredValues(uses, complete)).toEqual([]);
    expect(valueMapCheck(project, complete, map.id).issues).toEqual([]);

    const saved = valueMapOf(complete, map.id, map);
    expect(saved.entries).toHaveLength(1500);
    expect(saved.entries.at(-1)).toEqual({
      sourceValue: "101499",
      sourceLabel: "Item 101499",
      action: { kind: "absent" },
    });
    const after = applyChanges(project, [updateValueMap(saved, new Map())]);
    if (!after.ok) throw new Error("not saved");
    expect(
      checkIntegrity(after.project).filter(
        (r) => r.severity === "error" && r.code.startsWith("VALUE_MAP"),
      ),
    ).toEqual([]);
  });
});
