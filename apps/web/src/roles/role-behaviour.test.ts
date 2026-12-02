import { type Condition, type ProjectFile, isProjectFile } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import metastra from "../../../../fixtures/fml-examples/metastra/project.json";
import {
  chosenGroup,
  conditionOfGuided,
  guidedOf,
  multiplicityForm,
  multiplicityIssue,
  multiplicityOf,
  proposedContext,
  ruleIssue,
} from "./role-behaviour";

const load = (): ProjectFile => {
  const copy = JSON.parse(JSON.stringify(metastra)) as unknown;
  if (!isProjectFile(copy)) throw new Error("not a project");
  return copy;
};

describe("the guided creation condition (C4, #30)", () => {
  it("shows every Metastra condition in the guide and gives it back unchanged", () => {
    for (const role of load().instances) {
      const guided = guidedOf(role.createWhen);
      expect(guided).toBeDefined();
      if (guided !== undefined) expect(conditionOfGuided(guided)).toEqual(role.createWhen);
    }
  });

  it("keeps out what the guide cannot show: nested groups, not, expressions", () => {
    const nested: Condition = {
      op: "or",
      conditions: [
        { op: "empty", columnId: "a" },
        {
          op: "and",
          conditions: [
            { op: "notEmpty", columnId: "b" },
            { op: "equals", columnId: "c", value: "1" },
          ],
        },
      ],
    };
    expect(guidedOf(nested)).toBeUndefined();
    expect(guidedOf({ op: "not", condition: { op: "empty", columnId: "a" } })).toBeUndefined();
    expect(
      guidedOf({ op: "expression", language: "fhirpath", expression: "true" }),
    ).toBeUndefined();
    expect(guidedOf(undefined)).toEqual({ combine: "all", rules: [] });
    expect(conditionOfGuided({ combine: "any", rules: [] })).toBeUndefined();
  });

  it("joins rules with or when any rule is enough", () => {
    expect(
      conditionOfGuided({
        combine: "any",
        rules: [
          { columnId: "a", op: "empty", values: [] },
          { columnId: "b", op: "notIn", values: ["x", "y"] },
        ],
      }),
    ).toEqual({
      op: "or",
      conditions: [
        { op: "empty", columnId: "a" },
        { op: "notIn", columnId: "b", values: ["x", "y"] },
      ],
    });
  });

  it("needs a column of the role's table and the values of the operator", () => {
    const source = load().sources[0];
    const id = "col_osteo_yn";
    expect(ruleIssue({ columnId: "", op: "notEmpty", values: [] }, source)).toBe("columnMissing");
    expect(ruleIssue({ columnId: "col_other", op: "notEmpty", values: [] }, source)).toBe(
      "columnOtherTable",
    );
    expect(ruleIssue({ columnId: id, op: "equals", values: [] }, source)).toBe("valueMissing");
    expect(ruleIssue({ columnId: id, op: "in", values: ["1", " "] }, source)).toBe("valueMissing");
    expect(ruleIssue({ columnId: id, op: "in", values: ["1", "1"] }, source)).toBe("valueRepeated");
    expect(ruleIssue({ columnId: id, op: "in", values: ["1", "-1"] }, source)).toBeUndefined();
  });
});

describe("multiplicity and context (C2, C3, #28, #29)", () => {
  it("edits one per row or per group of key columns, keeping the group's order", () => {
    const project = load();
    const source = project.sources[0];
    const visit = project.instances.find((i) => i.id === "ins_encounter0");
    if (visit === undefined) throw new Error("fixture changed");
    const form = multiplicityForm(visit.multiplicity);
    expect(multiplicityOf(form)).toEqual(visit.multiplicity);
    expect(multiplicityIssue({ kind: "perGroup", groupBy: [] }, source)).toBe("groupEmpty");
    expect(multiplicityIssue({ kind: "perGroup", groupBy: ["col_x"] }, source)).toBe(
      "groupOtherTable",
    );
    expect(multiplicityIssue(form, source)).toBeUndefined();
    expect(
      chosenGroup(source, ["col_encounter_fo"], new Set(["col_encounter_fo", "col_patient_id"])),
    ).toEqual(["col_encounter_fo", "col_patient_id"]);
  });

  it("proposes the only Patient and Encounter roles as a new role's context", () => {
    const project = load();
    expect(proposedContext(project, "Observation")).toEqual({
      patientInstanceId: "ins_patient0",
      encounterInstanceId: "ins_encounter0",
    });
    expect(proposedContext(project, "Encounter")).toEqual({ patientInstanceId: "ins_patient0" });
    expect(proposedContext(project, "Patient")).toEqual({});
    const [patient] = project.instances;
    if (patient === undefined) throw new Error("fixture changed");
    project.instances.push({ ...patient, id: "ins_patient1", index: 1 });
    expect(proposedContext(project, "Observation")).toEqual({
      encounterInstanceId: "ins_encounter0",
    });
  });
});
