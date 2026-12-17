// @vitest-environment jsdom
/**
 * The complete FirstOverview fixture (fixtures/fml-examples/metastra-full, #278) starts from the
 * table the dictionary import builds from the Metastra data dictionary: its 100 columns keep the
 * names, types, labels, allowed values and sections the import gives them. The builder
 * (tooling/golden/first-overview/build-project.mjs) adds to them (date formats, missing values,
 * descriptions, review statuses) and changes only the types in TYPE_EDITS, as a user would in the grid.
 *
 * The table as imported is also written to .tmp/first-overview/source.json, the builder's input.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Column, type ProjectFile, isKnownTimeZone } from "@cindermed/model";
import { describe, expect, it } from "vitest";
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

const root = resolve(import.meta.dirname, "../../../..");

/**
 * The builder's type edits: "quest_kps" is a list in the dictionary, but its values are the exact
 * Karnofsky scores (0 to 100), mapped to Observation.valueInteger.
 */
const TYPE_EDITS: Readonly<Record<string, Column["dataType"]>> = { quest_kps: "integer" };
const settings = { headerRow: 2, skipRows: 0 };

/** The FirstOverview table as the import wizard builds it, every warning fixed as proposed. */
function importedTable() {
  const rows = openWorkbook(
    readFileSync(join(root, "fixtures/excel/Dictionary_METASTRA_FHIR_Last.xlsx")),
  ).readSheet("FirstOverview");
  const columns = dictionaryColumns(rows, settings);
  const roles = proposeRoles(columns);
  const read = readDictionary(rows, settings, columns, roles, "allowedValuesOfPrevious");
  const typeRules = Object.fromEntries(
    read.variables.flatMap((v) => {
      const rule = defaultTypeRule(v.fileType);
      return rule === undefined ? [] : [[v.fileType, rule]];
    }),
  );
  const choices: DictionaryChoices = {
    tableName: "FirstOverview",
    timeZone: "",
    typeRules,
    typeOverrides: {},
    uncoded: {},
    multiSeparator: ",",
  };
  const issues = dictionaryIssues(read, choices, roles, [], isKnownTimeZone);
  // The fixes the wizard proposes: a string type where the file has none, labels as codes.
  const fixed: DictionaryChoices = {
    ...choices,
    typeOverrides: Object.fromEntries(
      issues.flatMap((i) => (i.code === "typeMissing" && "row" in i ? [[i.row, "string"]] : [])),
    ),
    uncoded: Object.fromEntries(
      issues.flatMap((i) =>
        i.code === "valuesWithoutCode" && "row" in i ? [[i.row, "useLabel"]] : [],
      ),
    ),
  };
  const errors = dictionaryIssues(read, fixed, roles, [], isKnownTimeZone).filter(
    (i) => i.severity === "error",
  );
  if (errors.length > 0) throw new Error(JSON.stringify(errors));
  let n = 0;
  return buildDictionarySource(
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
    new Date("2026-12-17T09:00:00Z"),
  );
}

/** What the fixture keeps from the import, with the section by name instead of by id. */
function imported(column: Column, sections: ReadonlyMap<string, string>) {
  return {
    name: column.name,
    originalName: column.originalName,
    label: column.label,
    dataType: column.dataType,
    allowedValues: column.allowedValues,
    multiValue: column.multiValue,
    section: column.sectionId === undefined ? undefined : sections.get(column.sectionId),
  };
}

describe("the complete FirstOverview fixture (#278)", () => {
  const source = importedTable();
  const out = join(root, ".tmp/first-overview");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "source.json"), `${JSON.stringify(source, null, 2)}\n`);

  it("imports the 100 variables of the dictionary", () => {
    expect(source.columns).toHaveLength(100);
    expect(source.sections).toHaveLength(11);
  });

  it("keeps every column as the dictionary import builds it", () => {
    const fixture = JSON.parse(
      readFileSync(join(root, "fixtures/fml-examples/metastra-full/project.json"), "utf8"),
    ) as ProjectFile;
    const [table] = fixture.sources;
    const names = (s: typeof source) =>
      new Map((s.sections ?? []).map((section) => [section.id, section.name]));
    const edited = source.columns.map((c) => {
      const dataType = TYPE_EDITS[c.name];
      return dataType === undefined ? c : { ...c, dataType };
    });
    expect(table.columns.map((c) => imported(c, names(table)))).toEqual(
      edited.map((c) => imported(c, names(source))),
    );
    // Each edit changes the imported type.
    for (const [name, dataType] of Object.entries(TYPE_EDITS))
      expect(source.columns.find((c) => c.name === name)?.dataType).not.toBe(dataType);
  });
});
