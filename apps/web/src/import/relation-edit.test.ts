import {
  type ProjectFile,
  type SourceRelation,
  applyChanges,
  checkIntegrity,
} from "@cindermed/model";
import { describe, expect, it } from "vitest";
import motu from "../../../../fixtures/fml-examples/motu/project.json";
import {
  type RelationForm,
  createRelation,
  deleteRelation,
  newRelationForm,
  proposedPairs,
  relationCheck,
  relationFormOf,
  relationOf,
  relationText,
  relationUses,
  unreachableRoles,
  updateRelation,
} from "./relation-edit";

const project = () => structuredClone(motu) as unknown as ProjectFile;
const fixtureRelations = () => project().sourceRelations ?? [];
const withoutRelations = (): ProjectFile => ({ ...project(), sourceRelations: [] });
const relation = (id: string): SourceRelation => {
  const found = fixtureRelations().find((r) => r.id === id);
  if (found === undefined) throw new Error(`no relation ${id}`);
  return found;
};

describe("proposedPairs", () => {
  it("pairs the key of the table pointed to with the columns of the same name", () => {
    const p = withoutRelations();
    expect(proposedPairs(p, "src_stay", "src_patient")).toEqual([
      { from: "col_s_id", to: "col_p_id" },
    ]);
    expect(proposedPairs(p, "src_fall", "src_stay")).toEqual([
      { from: "col_f_id", to: "col_s_id" },
      { from: "col_f_adm", to: "col_s_adm" },
    ]);
  });

  it("leaves a key column without a column of the same name to be chosen", () => {
    const p = withoutRelations();
    // Patient has no AdmissionDate: the second key column of HospitalStay stays open.
    expect(proposedPairs(p, "src_patient", "src_stay")).toEqual([
      { from: "col_p_id", to: "col_s_id" },
      { from: "", to: "col_s_adm" },
    ]);
  });

  it("proposes one empty pair when the table pointed to has no row key", () => {
    const p = withoutRelations();
    delete p.sources[0].rowKey;
    expect(proposedPairs(p, "src_stay", "src_patient")).toEqual([{ from: "", to: "" }]);
  });
});

describe("relationOf", () => {
  it("builds the MOTU relations from the proposed pairs", () => {
    const p = withoutRelations();
    const built = [
      ["rel_stay_patient", "src_stay", "src_patient"],
      ["rel_fall_patient", "src_fall", "src_patient"],
      ["rel_fall_stay", "src_fall", "src_stay"],
    ].map(([id = "", from = "", to = ""]) =>
      relationOf(
        {
          fromSourceId: from,
          toSourceId: to,
          pairs: proposedPairs(p, from, to),
          cardinality: "manyToOne",
        },
        id,
      ),
    );
    expect(built).toEqual(fixtureRelations());
  });

  it("round-trips a relation through the form, cardinality included", () => {
    const oneToOne: SourceRelation = { ...relation("rel_fall_stay"), cardinality: "oneToOne" };
    expect(relationOf(relationFormOf(oneToOne), oneToOne.id)).toEqual(oneToOne);
    expect(relationOf(relationFormOf(relation("rel_fall_stay")), "rel_fall_stay")).toEqual(
      relation("rel_fall_stay"),
    );
  });
});

describe("relationCheck", () => {
  const form = (change: Partial<RelationForm> = {}): RelationForm => ({
    ...relationFormOf(relation("rel_fall_stay")),
    ...change,
  });

  it("accepts a relation that is not in the project yet", () => {
    expect(relationCheck(withoutRelations(), form())).toEqual({
      issues: [],
      pairs: [undefined, undefined],
    });
  });

  it("refuses the same relation twice, but not the relation being edited", () => {
    expect(relationCheck(project(), form()).issues).toEqual(["relationExists"]);
    expect(relationCheck(project(), form(), "rel_fall_stay").issues).toEqual([]);
  });

  it("needs two different tables and at least one pair", () => {
    const p = withoutRelations();
    expect(relationCheck(p, form({ toSourceId: "src_fall" })).issues).toContain("sameTable");
    expect(relationCheck(p, form({ toSourceId: "src_gone" })).issues).toContain("tableMissing");
    expect(relationCheck(p, form({ pairs: [] })).issues).toEqual(["noPairs"]);
  });

  it("needs a column of the right table on both sides of each pair", () => {
    const p = withoutRelations();
    const check = relationCheck(
      p,
      form({
        pairs: [
          { from: "col_f_id", to: "" },
          { from: "col_p_id", to: "col_s_adm" },
        ],
      }),
    );
    expect(check.pairs).toEqual(["pairIncomplete", "pairIncomplete"]);
    expect(check.issues).toEqual(["pairIncomplete"]);
  });

  it("refuses a column paired twice and columns of different types", () => {
    const p = withoutRelations();
    const check = relationCheck(
      p,
      form({
        pairs: [
          { from: "col_f_id", to: "col_s_id" },
          { from: "col_f_id", to: "col_s_adm" },
          { from: "col_f_date", to: "col_s_id" },
        ],
      }),
    );
    expect(check.pairs).toEqual([undefined, "columnRepeated", "columnRepeated"]);
    const types = relationCheck(p, form({ pairs: [{ from: "col_f_date", to: "col_s_id" }] }));
    expect(types).toEqual({ issues: ["typeMismatch"], pairs: ["typeMismatch"] });
  });
});

describe("uses", () => {
  it("lists the references that go through a relation", () => {
    const p = project();
    expect(relationUses(p, "rel_fall_stay").map((m) => m.id)).toEqual(["map_09"]);
    expect(relationUses(p, "rel_stay_patient").map((m) => m.id)).toEqual(["map_06"]);
  });

  it("names the roles whose ids the relation cannot rebuild (rule 5)", () => {
    const p = project();
    const full = relationFormOf(relation("rel_fall_stay"));
    expect(unreachableRoles(p, full)).toEqual([]);
    const idOnly = { ...full, pairs: full.pairs.slice(0, 1) };
    expect(unreachableRoles(p, idOnly).map((r) => r.id)).toEqual(["ins_encounter0"]);
  });

  it("shows the tables and columns by their current names", () => {
    expect(relationText(project(), relation("rel_fall_stay"))).toEqual({
      from: { table: "Fall", columns: "AnonymousID, AdmissionDate" },
      to: { table: "HospitalStay", columns: "AnonymousID, AdmissionDate" },
    });
  });
});

describe("changes", () => {
  it("creates, updates and deletes a relation, and the project stays valid", () => {
    const versions = new Map<string, string>();
    const start = withoutRelations();
    const created = applyChanges(start, [createRelation(relation("rel_stay_patient"))]);
    if (!created.ok) throw new Error("not created");
    expect(created.project.sourceRelations).toEqual([relation("rel_stay_patient")]);

    const oneToOne: SourceRelation = { ...relation("rel_stay_patient"), cardinality: "oneToOne" };
    const updated = applyChanges(created.project, [updateRelation(oneToOne, versions)]);
    if (!updated.ok) throw new Error("not updated");
    expect(updated.project.sourceRelations).toEqual([oneToOne]);

    const deleted = applyChanges(updated.project, [deleteRelation(oneToOne, versions)]);
    if (!deleted.ok) throw new Error("not deleted");
    expect(deleted.project.sourceRelations).toEqual([]);
  });

  it("restores the MOTU project: the integrity rules find no error", () => {
    const p = withoutRelations();
    const changes = fixtureRelations().map((r) => createRelation(r));
    const result = applyChanges(p, changes);
    if (!result.ok) throw new Error("not applied");
    expect(checkIntegrity(result.project).filter((r) => r.severity === "error")).toEqual([]);
  });

  it("proposes the first two tables for a new relation", () => {
    const form = newRelationForm(withoutRelations());
    expect(form).toEqual({
      fromSourceId: "src_patient",
      toSourceId: "src_stay",
      pairs: proposedPairs(withoutRelations(), "src_patient", "src_stay"),
      cardinality: "manyToOne",
    });
  });
});
