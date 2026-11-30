import { type Column, type ProjectFile, applyChanges, validateProject } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import metastra from "../../../../fixtures/fml-examples/metastra/project.json";
import type { StoreChange } from "../storage/project-store";
import {
  addColumn,
  addSection,
  columnUses,
  deleteColumn,
  duplicateColumn,
  freeName,
  mergeColumns,
  moveColumn,
  nameIssue,
  renameColumn,
  renameSection,
  splitColumn,
  splitNames,
  countUses,
} from "./source-edit";

const project = metastra as unknown as ProjectFile;
const source = project.sources[0];
const column = (id: string): Column => {
  const found = source.columns.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no column ${id}`);
  return found;
};
const versions = new Map([
  ["column/col_hb_unit", "4"],
  ["mapping/map_0010", "9"],
]);

/** Applies changes and checks the project still matches the schema. */
function applied(changes: readonly StoreChange[]): ProjectFile {
  const result = applyChanges(project, changes);
  if (!result.ok) throw new Error(JSON.stringify(result));
  expect(validateProject(result.project).filter((r) => r.code === "SCHEMA_VIOLATION")).toEqual([]);
  return result.project;
}

describe("manual source editing (B6)", () => {
  it("finds what uses a column: mapping rows, roles, relations", () => {
    const uses = columnUses(project, "col_patient_id");
    expect(uses.mappings.map((m) => m.id)).toEqual(["map_0001"]);
    expect(uses.instances.length).toBe(6);
    expect(countUses(project, "col_hb_unit")).toBe(1);
    // A role's creation condition counts too.
    expect(columnUses(project, "col_proc_surg_yn").instances.map((i) => i.id)).toEqual([
      "ins_proc0",
    ]);
  });

  it("adds a variable created by hand, at the end, and checks names", () => {
    expect(nameIssue(source, "patient_id")).toBe("nameTaken");
    expect(nameIssue(source, "patient_id", "col_patient_id")).toBeUndefined();
    expect(nameIssue(source, " x")).toBe("nameInvalid");
    expect(nameIssue(source, "")).toBe("nameMissing");
    const change = addColumn(
      source,
      { name: "notes", dataType: "string", sectionId: "sec_pain" },
      "col_new_notes",
    );
    expect(change).toMatchObject({
      op: "create",
      parentId: source.id,
      value: { name: "notes", order: 11, sectionId: "sec_pain", provenance: { kind: "user" } },
    });
    const after = applied([
      change,
      addColumn(source, { name: "levels", dataType: "multipleChoice" }, "col_new_levels"),
    ]);
    expect(after.sources[0].columns.at(-1)).toMatchObject({
      multiValue: { encoding: "delimited", separator: "," },
    });
  });

  it("renames, keeping the data's name as the alias the FML reads", () => {
    const renamed = renameColumn(column("col_hb_unit"), "obs_bloodt_hb_unit", versions);
    expect(renamed).toMatchObject({
      op: "update",
      readVersion: "4",
      value: { name: "obs_bloodt_hb_unit", originalName: "obs_bloodt_hb_spec" },
    });
    const back = renameColumn(
      { ...column("col_hb_unit"), name: "obs_bloodt_hb_unit", originalName: "obs_bloodt_hb_spec" },
      "obs_bloodt_hb_spec",
      versions,
    );
    expect((back as { value: Column }).value).not.toHaveProperty("originalName");
    const byHand = renameColumn(
      { ...column("col_hb_unit"), provenance: { kind: "user" } },
      "y",
      versions,
    );
    expect((byHand as { value: Column }).value).not.toHaveProperty("originalName");
    applied([renamed]);
  });

  it("moves, duplicates and deletes variables, and edits sections", () => {
    const after = applied([
      moveColumn(column("col_gender"), "sec_pain", versions),
      moveColumn(column("col_birthdate"), "", versions),
      duplicateColumn(
        source,
        { ...column("col_gender"), originalName: "Gender " },
        "col_gender_copy",
      ),
      deleteColumn(column("col_proc_surg_yn"), versions),
      addSection(source, "Imaging", "sec_imaging", versions),
    ]);
    const columns = after.sources[0].columns;
    expect(columns.find((c) => c.id === "col_gender")?.sectionId).toBe("sec_pain");
    expect(columns.find((c) => c.id === "col_birthdate")).not.toHaveProperty("sectionId");
    expect(columns.find((c) => c.id === "col_gender_copy")).toMatchObject({
      name: "patient_gender_copy",
      provenance: { kind: "user" },
    });
    expect(columns.find((c) => c.id === "col_gender_copy")).not.toHaveProperty("originalName");
    expect(columns.some((c) => c.id === "col_proc_surg_yn")).toBe(false);
    expect(after.sources[0].sections?.at(-1)).toEqual({
      id: "sec_imaging",
      name: "Imaging",
      order: 5,
    });
    const renamed = applied([renameSection(source, "sec_pain", "Pain assessment", versions)]);
    expect(renamed.sources[0].sections?.find((s) => s.id === "sec_pain")?.name).toBe(
      "Pain assessment",
    );
    expect(freeName(source, "patient_gender")).toBe("patient_gender_2");
  });

  it("merges two entries of the same data column, pointing every use at the one kept", () => {
    const keep = { ...column("col_hb"), description: "" };
    const changes = mergeColumns(project, keep, column("col_hb_unit"), versions);
    expect(changes.map((c) => `${c.op} ${c.kind} ${"id" in c ? c.id : ""}`)).toEqual([
      "update column col_hb",
      "update mapping map_0010",
      "delete column col_hb_unit",
    ]);
    expect(changes[1]).toMatchObject({ readVersion: "9" });
    const after = applied(changes);
    const row = after.mappings.find((m) => m.id === "map_0010");
    expect(JSON.stringify(row)).not.toContain("col_hb_unit");
    expect(JSON.stringify(row)).toContain("col_hb");
    const merged = after.sources[0].columns.find((c) => c.id === "col_hb");
    expect(merged?.description).toBe(column("col_hb_unit").description);
    expect(merged?.allowedValues?.map((v) => v.code)).toEqual(
      column("col_hb_unit").allowedValues?.map((v) => v.code),
    );
  });

  it("merges a row-key column, keeping the key once", () => {
    const changes = mergeColumns(
      project,
      column("col_encounter_fo"),
      column("col_patient_id"),
      new Map(),
    );
    const after = applied(changes);
    expect(after.sources[0].rowKey).toEqual(["col_encounter_fo"]);
    expect(JSON.stringify(after.instances)).not.toContain("col_patient_id");
  });

  it("splits an entry into new columns beside it", () => {
    expect(splitNames("bp_systolic, bp_diastolic\n\n")).toEqual(["bp_systolic", "bp_diastolic"]);
    let n = 0;
    const changes = splitColumn(
      source,
      column("col_pain_axial"),
      ["pain_axial_rest", "pain_axial_move"],
      () => `col_split_${String((n += 1))}`,
    );
    const after = applied(changes);
    const added = after.sources[0].columns.slice(-2);
    expect(added.map((c) => [c.name, c.dataType, c.sectionId, c.provenance?.kind])).toEqual([
      ["pain_axial_rest", "categorical", "sec_pain", "user"],
      ["pain_axial_move", "categorical", "sec_pain", "user"],
    ]);
    expect(after.sources[0].columns.some((c) => c.id === "col_pain_axial")).toBe(true);
  });
});
