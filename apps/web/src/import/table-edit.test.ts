import { type ProjectFile, type Source, applyChanges } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import motu from "../../../../fixtures/fml-examples/motu/project.json";
import { buildSource, columnDrafts, fileColumns, keyIssues } from "./source-draft";
import {
  chosenKey,
  deleteTable,
  keyChanged,
  tableNameIssue,
  tableUses,
  updateTable,
} from "./table-edit";

const project = () => structuredClone(motu) as unknown as ProjectFile;
const table = (p: ProjectFile, name: string): Source => {
  const found = p.sources.find((s) => s.name === name);
  if (found === undefined) throw new Error(`no table ${name}`);
  return found;
};

describe("tableUses", () => {
  it("finds the rows, roles and relations of a table and of its columns", () => {
    const p = project();
    const uses = tableUses(p, table(p, "HospitalStay"));
    expect(uses.relations.map((r) => r.id).sort()).toEqual(["rel_fall_stay", "rel_stay_patient"]);
    expect(uses.instances.length).toBeGreaterThan(0);
    expect(uses.mappings.length).toBeGreaterThan(0);
    expect(uses.instances.every((i) => JSON.stringify(i).includes("src_stay"))).toBe(true);
  });
});

describe("tableNameIssue", () => {
  it("needs a free, one-line name without outer spaces", () => {
    const p = project();
    expect(tableNameIssue(p, "")).toBe("tableNameMissing");
    expect(tableNameIssue(p, " Fall")).toBe("tableNameInvalid");
    expect(tableNameIssue(p, "Fall\nX")).toBe("tableNameInvalid");
    expect(tableNameIssue(p, "Fall")).toBe("tableNameTaken");
    expect(tableNameIssue(p, "Fall", "src_fall")).toBeUndefined();
    expect(tableNameIssue(p, "Visit")).toBeUndefined();
  });
});

describe("chosenKey", () => {
  it("keeps the order of the current key and adds new columns in table order", () => {
    const p = project();
    const fall = table(p, "Fall");
    expect(chosenKey(fall, new Set(["col_f_date", "col_f_id", "col_f_adm"]))).toEqual([
      "col_f_id",
      "col_f_adm",
      "col_f_date",
    ]);
    const reordered: Source = { ...fall, rowKey: ["col_f_date"] };
    expect(chosenKey(reordered, new Set(["col_f_id", "col_f_date"]))).toEqual([
      "col_f_date",
      "col_f_id",
    ]);
    expect(keyChanged(fall.rowKey, ["col_f_id", "col_f_adm", "col_f_date"])).toBe(false);
    expect(keyChanged(fall.rowKey, ["col_f_adm", "col_f_id", "col_f_date"])).toBe(true);
    expect(keyChanged(undefined, [])).toBe(false);
  });
});

describe("updateTable", () => {
  it("changes name, description and row key, never the columns", () => {
    const p = project();
    const stay = table(p, "HospitalStay");
    const change = updateTable(
      stay,
      { name: "Stay", description: "  One stay.  ", rowKey: ["col_s_id"] },
      new Map([["source/src_stay", "4"]]),
    );
    expect(change).toMatchObject({
      op: "update",
      kind: "source",
      id: "src_stay",
      readVersion: "4",
    });
    expect(change.op === "update" && "columns" in change.value).toBe(false);
    const result = applyChanges(p, [change]);
    if (!result.ok) throw new Error(result.reason);
    const updated = table(result.project, "Stay");
    expect(updated.description).toBe("One stay.");
    expect(updated.rowKey).toEqual(["col_s_id"]);
    expect(updated.columns).toEqual(stay.columns);
  });

  it("drops an empty description and an empty row key", () => {
    const p = project();
    const result = applyChanges(p, [
      updateTable(table(p, "Fall"), { name: "Fall", description: " ", rowKey: [] }, new Map()),
    ]);
    if (!result.ok) throw new Error(result.reason);
    const fall = table(result.project, "Fall");
    expect(fall.description).toBeUndefined();
    expect(fall.rowKey).toBeUndefined();
  });
});

describe("deleteTable", () => {
  it("deletes a table with its columns", () => {
    const p = project();
    const result = applyChanges(p, [
      deleteTable(table(p, "Fall"), new Map([["source/src_fall", "2"]])),
    ]);
    if (!result.ok) throw new Error(result.reason);
    expect(result.project.sources.map((s) => s.name)).toEqual(["MotuPatient", "HospitalStay"]);
  });

  it("keeps the last table: the model refuses to delete it", () => {
    const p = project();
    p.sources = [table(p, "Fall")];
    const result = applyChanges(p, [deleteTable(table(p, "Fall"), new Map())]);
    expect(result).toMatchObject({ ok: false, reason: "refused" });
  });
});

describe("row key of an imported file", () => {
  const rows = [
    ["AnonymousID", "AdmissionDate", "Note"],
    ["1042", "03/09/2023", "a"],
    ["1042", "03/09/2023", "b"],
    ["1043", "", "c"],
    ["1044", "05/09/2023", "d"],
  ];
  const { columns } = fileColumns(rows, { headerRow: 1, skipRows: 0 });

  it("counts blank and repeated keys, never showing a value", () => {
    expect(keyIssues(columns, ["A"])).toEqual([
      { severity: "warning", code: "keyDuplicate", count: 1 },
    ]);
    expect(keyIssues(columns, ["A", "B"])).toEqual([
      { severity: "warning", code: "keyBlank", count: 1 },
      { severity: "warning", code: "keyDuplicate", count: 1 },
    ]);
    expect(keyIssues(columns, ["C"])).toEqual([]);
    expect(keyIssues(columns, [])).toEqual([]);
  });

  it("becomes the table's row key with its description", () => {
    let n = 0;
    const source = buildSource(
      {
        tableName: "HospitalStay",
        timeZone: "",
        description: " Stays. ",
        rowKey: ["B", "A"],
        columns: columnDrafts(columns),
      },
      { fileName: "stays.csv", headerRow: 1, skipRows: 0 },
      (kind) => `${kind}_${String((n += 1))}`,
      new Date("2026-12-01T00:00:00Z"),
    );
    expect(source.description).toBe("Stays.");
    expect(source.columns.map((c) => c.id)).toEqual(["column_2", "column_3", "column_4"]);
    expect(source.rowKey).toEqual(["column_3", "column_2"]);
  });
});
