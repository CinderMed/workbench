import { type ProjectFile, isProjectFile } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import motu from "../../../fixtures/fml-examples/motu/project.json";
import { fhirRelease, initials } from "./App";
import { projectSummary } from "./projects/ProjectScreen";

describe("the header of the signed-in app (#239)", () => {
  it("writes a person's initials", () => {
    expect(initials("Ada Mapper")).toBe("AM");
    expect(initials("  laura  maria bianchi ")).toBe("LB");
    expect(initials("Ada")).toBe("A");
    expect(initials("")).toBe("");
  });

  it("names the FHIR release", () => {
    expect(fhirRelease("4.0.1")).toBe("R4");
    expect(fhirRelease("5.0.0")).toBe("R5");
    expect(fhirRelease("6.0.0-ballot")).toBe("6.0.0-ballot");
  });

  it("summarises the project's source: one file, or several tables", () => {
    const copy = JSON.parse(JSON.stringify(motu)) as unknown;
    if (!isProjectFile(copy)) throw new Error("not a project");
    const project: ProjectFile = copy;
    expect(projectSummary(project)).toEqual({
      name: project.project.name,
      fhirVersion: "4.0.1",
      tables: 3,
      columns: 9,
    });
    const [patient] = project.sources;
    project.sources = [
      { ...patient, import: { fileName: "MotuPatient.csv", fileKind: "data" } },
    ] as ProjectFile["sources"];
    expect(projectSummary(project)).toMatchObject({
      tables: 1,
      columns: 3,
      file: "MotuPatient.csv",
    });
  });
});
