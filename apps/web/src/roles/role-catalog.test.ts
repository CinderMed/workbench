import { isProjectFile } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import metastra from "../../../../fixtures/fml-examples/metastra/project.json";
import { syntheticDefinitions } from "../validation/synthetic-definitions";
import { profilesFor, resourceTypes, roleTypeIssue } from "./role-catalog";
import { createWhenText, multiplicityText } from "./role-text";

const PROFILE = "http://example.org/fhir/StructureDefinition/example-patient";

describe("the role catalogue (C1, #27)", () => {
  const { defs } = syntheticDefinitions({ withProfile: true });

  it("lists the concrete resource types and the profiles of a type", () => {
    expect(resourceTypes(defs)).toEqual(["Observation", "Patient"]);
    expect(profilesFor(defs, "Patient")).toEqual([
      { url: PROFILE, name: "ExamplePatient", package: "example.ig#1.0.0" },
    ]);
    expect(profilesFor(defs, "Observation")).toEqual([]);
  });

  it("checks the type and profile, strictly with definitions", () => {
    expect(roleTypeIssue(defs, "", "")).toBe("typeMissing");
    expect(roleTypeIssue(defs, "Patiente", "")).toBe("typeUnknown");
    expect(roleTypeIssue(defs, "Observation", PROFILE)).toBe("profileOtherType");
    expect(roleTypeIssue(defs, "Patient", PROFILE)).toBeUndefined();
    // A profile the definitions do not have is kept: validation reports it.
    expect(
      roleTypeIssue(defs, "Patient", "http://other.org/StructureDefinition/x"),
    ).toBeUndefined();
    // Without definitions only an empty type is refused.
    expect(roleTypeIssue(undefined, "Anything", "")).toBeUndefined();
    expect(roleTypeIssue(undefined, "", "")).toBe("typeMissing");
  });
});

describe("a role in words (screen 6)", () => {
  const project = JSON.parse(JSON.stringify(metastra)) as unknown;
  if (!isProjectFile(project)) throw new Error("not a project");
  const role = (label: string) => {
    const found = project.instances.find((i) => i.label === label);
    if (found === undefined) throw new Error(`no role ${label}`);
    return found;
  };

  it("says how many resources a role makes", () => {
    expect(multiplicityText(project, role("patient"))).toEqual({ kind: "perRow" });
    expect(multiplicityText(project, role("first visit"))).toEqual({
      kind: "perGroup",
      columns: "patient_id + encounter_fo",
    });
  });

  it("says when a role is created, as the mapping table does", () => {
    expect(createWhenText(project, role("patient"))).toBeUndefined();
    expect(createWhenText(project, role("first visit"))).toMatch(/encounter_fo/);
  });
});
