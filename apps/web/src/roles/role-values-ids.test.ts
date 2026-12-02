import { type ProjectFile, isProjectFile } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import metastra from "../../../../fixtures/fml-examples/metastra/project.json";
import motu from "../../../../fixtures/fml-examples/motu/project.json";
import { EMPTY_VALUE } from "../values/fhir-value";
import {
  codeChecked,
  fixedDraftOf,
  fixedIssues,
  fixedValuesOf,
  idPreview,
  idRuleFormOf,
  idRuleIssues,
  idRuleOf,
} from "./role-values-ids";

const load = (document: unknown): ProjectFile => {
  const copy = JSON.parse(JSON.stringify(document)) as unknown;
  if (!isProjectFile(copy)) throw new Error("not a project");
  return copy;
};

describe("fixed values (C5, #31)", () => {
  it("saves every fixture's fixed values back unchanged when not edited", () => {
    for (const project of [load(metastra), load(motu)])
      for (const role of project.instances) {
        const drafts = (role.fixedValues ?? []).map(fixedDraftOf);
        expect(fixedIssues(drafts).every((i) => i === undefined)).toBe(true);
        expect(fixedValuesOf(drafts)).toEqual(role.fixedValues ?? []);
      }
  });

  it("builds typed values, a coding typed here being manual", () => {
    expect(
      fixedValuesOf([
        { path: " status ", valueType: "code", value: { ...EMPTY_VALUE, value: "final" } },
        {
          path: "code",
          valueType: "CodeableConcept",
          value: { ...EMPTY_VALUE, system: "http://snomed.info/sct", code: "38082009" },
        },
      ]),
    ).toEqual([
      { path: "status", value: { type: "code", value: "final" } },
      {
        path: "code",
        value: {
          type: "CodeableConcept",
          coding: {
            system: "http://snomed.info/sct",
            code: "38082009",
            verification: { status: "manual" },
          },
        },
      },
    ]);
  });

  it("needs an element once, and a value of its type", () => {
    const status = { path: "status", valueType: "code", value: { ...EMPTY_VALUE, value: "x" } };
    expect(
      fixedIssues([
        status,
        status,
        { ...status, path: "" },
        { ...status, path: "a", value: EMPTY_VALUE },
        { ...status, path: "b", valueType: "integer", value: { ...EMPTY_VALUE, value: "1.5" } },
        { ...status, path: "c", valueType: "Coding" },
      ]),
    ).toEqual([
      undefined,
      "pathRepeated",
      "pathMissing",
      "valueRequired",
      "valueInvalid",
      "systemRequired",
    ]);
  });

  it("says whether a code was checked by a terminology server", () => {
    expect(codeChecked({ type: "code", value: "final" })).toBeUndefined();
    const coding = { system: "http://snomed.info/sct", code: "1" };
    expect(codeChecked({ type: "Coding", coding })).toBe(false);
    expect(
      codeChecked({ type: "Coding", coding: { ...coding, verification: { status: "manual" } } }),
    ).toBe(false);
  });
});

describe("id rules (C6, #32)", () => {
  const project = load(metastra);
  const source = project.sources[0];
  const visit = project.instances.find((i) => i.id === "ins_encounter0");
  if (visit === undefined) throw new Error("fixture changed");

  it("edits an id rule: literals first, defaults left out", () => {
    const form = idRuleFormOf(visit.idRule);
    expect(form).toMatchObject({
      enabled: true,
      literals: ["enc"],
      columns: ["col_patient_id", "col_encounter_fo"],
      encoding: "hash",
      hashLength: 24,
    });
    expect(idRuleOf(form)).toEqual({
      parts: [{ literal: "enc" }, { columnId: "col_patient_id" }, { columnId: "col_encounter_fo" }],
    });
    expect(idRuleOf({ ...form, enabled: false })).toBeUndefined();
    expect(idRuleOf({ ...form, encoding: "sanitize", separator: "." })).toEqual({
      parts: [{ literal: "enc" }, { columnId: "col_patient_id" }, { columnId: "col_encounter_fo" }],
      separator: ".",
      encoding: "sanitize",
    });
  });

  it("previews the ids with placeholders, never data, and their length", () => {
    const form = idRuleFormOf(visit.idRule);
    expect(idPreview(project, form)).toEqual({
      text: "enc-<24 hex: patient_id + encounter_fo>",
      length: 28,
      atLeast: false,
    });
    expect(idPreview(project, { ...form, encoding: "sanitize" })).toEqual({
      text: "enc-<patient_id>-<encounter_fo>",
      length: 7,
      atLeast: true,
    });
  });

  it("checks characters, columns, hash length and the 64-character limit", () => {
    const form = idRuleFormOf(visit.idRule);
    expect(idRuleIssues(form, source)).toEqual([]);
    expect(idRuleIssues({ ...form, literals: ["enc visit"] }, source)).toEqual(["literalInvalid"]);
    expect(idRuleIssues({ ...form, separator: "_" }, source)).toEqual(["separatorInvalid"]);
    expect(idRuleIssues({ ...form, columns: ["col_x"] }, source)).toEqual(["columnOtherTable"]);
    expect(
      idRuleIssues({ ...form, columns: ["col_patient_id", "col_patient_id"] }, source),
    ).toEqual(["columnRepeated"]);
    expect(idRuleIssues({ ...form, hashLength: 50 }, source)).toEqual(["hashLengthInvalid"]);
    expect(idRuleIssues({ ...form, literals: ["x".repeat(40)] }, source)).toEqual(["tooLong"]);
    expect(idRuleIssues({ ...form, literals: [], columns: [] }, source)).toEqual(["noParts"]);
    expect(idRuleIssues({ ...form, enabled: false, literals: ["bad text"] }, source)).toEqual([]);
  });
});
