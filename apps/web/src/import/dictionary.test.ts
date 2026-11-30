// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isKnownTimeZone, validateProject, type ProjectFile } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import metastra from "../../../../fixtures/fml-examples/metastra/project.json";
import {
  type DictionaryChoices,
  buildDictionarySource,
  defaultTypeRule,
  dictionaryColumns,
  dictionaryIssues,
  proposeRoles,
  readDictionary,
} from "./dictionary";
import { openWorkbook } from "./xlsx";

const settings = { headerRow: 2, skipRows: 0 };
const firstOverview = () =>
  openWorkbook(
    readFileSync(
      resolve(import.meta.dirname, "../../../../fixtures/excel/Dictionary_METASTRA_FHIR_Last.xlsx"),
    ),
  ).readSheet("FirstOverview");

function choicesFor(fileTypes: readonly string[]): DictionaryChoices {
  const typeRules = Object.fromEntries(
    fileTypes.flatMap((t) => {
      const rule = defaultTypeRule(t);
      return rule === undefined ? [] : [[t, rule]];
    }),
  );
  return {
    tableName: "FirstOverview",
    timeZone: "",
    typeRules,
    typeOverrides: {},
    uncoded: {},
    multiSeparator: "",
  };
}

describe("the Metastra FirstOverview dictionary (module 5 done-when)", () => {
  const rows = firstOverview();
  const columns = dictionaryColumns(rows, settings);
  const roles = proposeRoles(columns);

  it("proposes the column roles from the headers", () => {
    expect(roles).toMatchObject({
      Label: "label",
      Description: "description",
      Variable: "name",
      "Data Type": "dataType",
      "Default values": "valueLabel",
      "REDCap code": "valueCode",
      Resource: "ignore",
      Field: "ignore",
    });
  });

  it("reads 100 variables and 11 sections, with continuation rows as allowed values", () => {
    const read = readDictionary(rows, settings, columns, roles, "allowedValuesOfPrevious");
    expect(read.variables).toHaveLength(100);
    expect(read.sections).toHaveLength(11);
    expect(read.sections[0]).toBe("Demographic data");
    const location = read.variables.find((v) => v.rawName === "proc_surg_loc");
    expect(location?.values).toHaveLength(24);
    expect(location?.values[0]).toMatchObject({ label: "C1", code: "1" });
    expect(read.variables.find((v) => v.rawName === "patient_gender")?.section).toBe(
      "Demographic data",
    );
    expect(read.rowKinds.get(7)).toBe("value");
    expect(read.rowKinds.get(35)).toBe("section");
    // Continuation rows ignored: the same variables, no values from them.
    const ignored = readDictionary(rows, settings, columns, roles, "ignore");
    expect(ignored.variables.find((v) => v.rawName === "proc_surg_loc")?.values).toHaveLength(1);
  });

  it("reports fixable warnings, then builds a valid table once they are fixed", () => {
    const read = readDictionary(rows, settings, columns, roles, "allowedValuesOfPrevious");
    const choices = choicesFor(read.variables.map((v) => v.fileType));
    const issues = dictionaryIssues(read, choices, roles, [], isKnownTimeZone);
    const codes = (code: string) => issues.filter((i) => i.code === code);
    expect(codes("nameChanged").map((i) => "name" in i && i.name)).toContain("quest_kps");
    expect(codes("valuesWithoutCode").map((i) => "name" in i && i.name)).toContain(
      "patient_gender",
    );
    expect(codes("typeMissing")).toHaveLength(2);
    expect(codes("separatorMissing")).toEqual([
      { severity: "error", code: "separatorMissing", count: 5 },
    ]);
    expect(codes("valuesLeftOut").map((i) => "name" in i && i.name)).toContain("obs_pt_weight");

    const missing = codes("typeMissing").map((i) => ("row" in i ? i.row : 0));
    const uncoded = Object.fromEntries(
      codes("valuesWithoutCode").map((i) => ["row" in i ? i.row : 0, "useLabel" as const]),
    );
    const fixed: DictionaryChoices = {
      ...choices,
      typeOverrides: Object.fromEntries(missing.map((row) => [row, "string" as const])),
      uncoded,
      multiSeparator: ",",
    };
    expect(
      dictionaryIssues(read, fixed, roles, [], isKnownTimeZone).filter(
        (i) => i.severity === "error",
      ),
    ).toEqual([]);

    let n = 0;
    const source = buildDictionarySource(
      read,
      fixed,
      {
        fileName: "Dictionary_METASTRA_FHIR_Last.xlsx",
        sheet: "FirstOverview",
        ...settings,
        roles,
        continuation: "allowedValuesOfPrevious",
      },
      (kind) => `${kind}_${String((n += 1)).padStart(6, "0")}`,
      new Date("2026-11-30T12:00:00Z"),
    );
    expect(source.columns).toHaveLength(100);
    expect(source.sections).toHaveLength(11);
    expect(source.import).toMatchObject({
      fileKind: "dictionary",
      sheet: "FirstOverview",
      headerRow: 2,
      continuationRows: "allowedValuesOfPrevious",
      columnRoles: { Variable: "name", "REDCap code": "valueCode" },
      typeRules: {
        "list, single choice": "categorical",
        "yes/no": "categorical",
        "list, multiple choice": "multipleChoice",
      },
    });
    const byName = (name: string) => source.columns.find((c) => c.name === name);
    expect(byName("quest_kps")).toMatchObject({
      originalName: "quest_kps ",
      dataType: "categorical",
    });
    expect(byName("patient_gender")).toMatchObject({
      dataType: "categorical",
      allowedValues: [
        { code: "Female", label: "Female" },
        { code: "Male", label: "Male" },
      ],
    });
    expect(byName("proc_surg_loc")).toMatchObject({
      dataType: "multipleChoice",
      multiValue: { encoding: "delimited", separator: "," },
    });
    expect(byName("obs_pt_weight")).not.toHaveProperty("allowedValues");
    expect(byName("patient_gender")?.sectionId).toBe(source.sections?.[0]?.id);

    // The table fits the project format, next to the fixture's.
    const project = metastra as unknown as ProjectFile;
    const results = validateProject({ ...project, sources: [...project.sources, source] });
    expect(results.filter((r) => r.code === "SCHEMA_VIOLATION")).toEqual([]);
  });
});

describe("dictionary rules", () => {
  const rows = [
    ["Section", "Name", "Type", "Value", "Code"],
    ["Visit", "visit_date", "datetime", "", ""],
    ["", "", "", "orphan?", "9"],
    ["Visit", "visit_type", "radio", "first", "1"],
    ["", "", "", "follow-up", "2"],
    ["", "", "", "again", "2"],
    ["Labs", "hb", "lab value", "", ""],
  ];
  const s = { headerRow: 1, skipRows: 0 };
  const columns = dictionaryColumns(rows, s);
  const roles = proposeRoles(columns);

  it("takes sections from a section column, and asks for unknown types and time zones", () => {
    expect(roles).toEqual({
      Section: "section",
      Name: "name",
      Type: "dataType",
      Value: "valueLabel",
      Code: "valueCode",
    });
    const read = readDictionary(rows, s, columns, roles, "allowedValuesOfPrevious");
    expect(read.sections).toEqual(["Visit", "Labs"]);
    expect(read.variables.map((v) => [v.rawName, v.section, v.values.length])).toEqual([
      ["visit_date", "Visit", 1],
      ["visit_type", "Visit", 3],
      ["hb", "Labs", 0],
    ]);
    const choices = choicesFor(read.variables.map((v) => v.fileType));
    const issues = dictionaryIssues(read, choices, roles, ["Visits"], isKnownTimeZone);
    expect(issues).toContainEqual({
      severity: "error",
      code: "typeRuleMissing",
      fileType: "lab value",
    });
    expect(issues).toContainEqual({ severity: "error", code: "timeZoneMissing" });
    expect(issues).toContainEqual({
      severity: "warning",
      code: "duplicateCodes",
      row: 4,
      name: "visit_type",
    });
    expect(issues).toContainEqual({
      severity: "warning",
      code: "valuesLeftOut",
      row: 2,
      name: "visit_date",
    });
    expect(
      dictionaryIssues(
        read,
        { ...choices, tableName: "Visits" },
        roles,
        ["Visits"],
        isKnownTimeZone,
      ),
    ).toContainEqual({
      severity: "error",
      code: "tableNameTaken",
    });
    expect(
      dictionaryIssues(read, choices, { ...roles, Name: "ignore" }, [], isKnownTimeZone),
    ).toContainEqual({
      severity: "error",
      code: "nameRoleMissing",
    });
  });

  it("keys roles by header, or by letter when a header is empty or repeated", () => {
    const keyed = dictionaryColumns([["a", "", "a", "b"]], s).map((c) => c.key);
    expect(keyed).toEqual(["A", "B", "C", "b"]);
  });
});
