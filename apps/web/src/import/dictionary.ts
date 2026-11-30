/**
 * Dictionary files (B3; mock-up screen 1): one row per variable, its columns given roles by the
 * user. Rows without a variable name are allowed values of the variable above, and rows with only
 * a label are sections (the Metastra format). The result is a new source table: its sections, and
 * a column per variable with its label, description, type and allowed values. Everything that
 * needs a decision is an issue, fixed in the wizard before confirming, never guessed.
 */
import type { Column, ColumnType, Source } from "@cindermed/model";
import type { TableSettings } from "./source-draft";
import { columnLetter, proposedName } from "./source-draft";

export const ROLES = [
  "name",
  "label",
  "description",
  "dataType",
  "valueLabel",
  "valueCode",
  "section",
  "ignore",
] as const;
export type Role = (typeof ROLES)[number];

export type Continuation = "allowedValuesOfPrevious" | "ignore";

/** A column of the dictionary file: its letter, header and the key its role is kept under. */
export interface DictionaryColumn {
  readonly index: number;
  readonly letter: string;
  readonly header: string;
  /**
   * The key of `columnRoles` (schema: "header or letter"): the header when it names one column
   * only, else the letter.
   */
  readonly key: string;
}

export function dictionaryColumns(
  rows: readonly (readonly string[])[],
  settings: TableSettings,
): DictionaryColumn[] {
  const header = rows[settings.headerRow - 1] ?? [];
  const width = Math.max(header.length, ...rows.slice(settings.headerRow).map((r) => r.length));
  const texts = Array.from({ length: width }, (_, i) => (header[i] ?? "").trim());
  return texts.map((text, index) => ({
    index,
    letter: columnLetter(index),
    header: text,
    key: text !== "" && texts.filter((t) => t === text).length === 1 ? text : columnLetter(index),
  }));
}

/** Roles proposed from the headers (`Variable` → name, `Data Type` → type, …); the rest ignored. */
export function proposeRoles(columns: readonly DictionaryColumn[]): Record<string, Role> {
  const rules: readonly [RegExp, Role][] = [
    [/^(variable|variable name|field name|name|var)$/i, "name"],
    [/^(label|field label|question)$/i, "label"],
    [/^(description|definition|meaning)$/i, "description"],
    [/^(data ?type|type|field type)$/i, "dataType"],
    [/^(default values|value labels?|choices|values?)$/i, "valueLabel"],
    [/(^|\s)(code|codes)$/i, "valueCode"],
    [/^(section|form|group|category)$/i, "section"],
  ];
  const taken = new Set<Role>();
  const roles: Record<string, Role> = {};
  for (const column of columns) {
    const found = rules.find(([test, role]) => !taken.has(role) && test.test(column.header));
    const role = found?.[1] ?? "ignore";
    if (role !== "ignore") taken.add(role);
    roles[column.key] = role;
  }
  return roles;
}

/** File types translated by default (case-insensitive); others need a rule from the user. */
const DEFAULT_TYPE_RULES: Readonly<Record<string, ColumnType>> = {
  text: "string",
  string: "string",
  "free text": "string",
  integer: "integer",
  int: "integer",
  number: "decimal",
  float: "decimal",
  decimal: "decimal",
  numeric: "decimal",
  date: "date",
  datetime: "dateTime",
  "date-time": "dateTime",
  "date time": "dateTime",
  boolean: "boolean",
  "yes/no": "categorical",
  yesno: "categorical",
  "list, single choice": "categorical",
  "single choice": "categorical",
  radio: "categorical",
  dropdown: "categorical",
  categorical: "categorical",
  "list, multiple choice": "multipleChoice",
  "multiple choice": "multipleChoice",
  checkbox: "multipleChoice",
};

export function defaultTypeRule(fileType: string): ColumnType | undefined {
  return DEFAULT_TYPE_RULES[fileType.trim().toLowerCase()];
}

/** A value of a variable as the file gives it. */
export interface FileValue {
  readonly label: string;
  readonly code: string;
  /** The row in the file, from 1. */
  readonly row: number;
}

/** A variable as read from the file. */
export interface FileVariable {
  readonly row: number;
  readonly rawName: string;
  readonly label: string;
  readonly description: string;
  readonly fileType: string;
  readonly section?: string;
  readonly values: readonly FileValue[];
}

export interface ReadDictionary {
  readonly variables: readonly FileVariable[];
  /** Section names in the order they appear. */
  readonly sections: readonly string[];
  /** What each data row became, for the preview. */
  readonly rowKinds: ReadonlyMap<number, "variable" | "value" | "section" | "skipped">;
  /** Values found before any variable. */
  readonly orphanValues: number;
}

/** Reads the dictionary rows under the roles. */
export function readDictionary(
  rows: readonly (readonly string[])[],
  settings: TableSettings,
  columns: readonly DictionaryColumn[],
  roles: Readonly<Record<string, Role>>,
  continuation: Continuation,
): ReadDictionary {
  const of = (role: Role) => columns.filter((c) => roles[c.key] === role).map((c) => c.index);
  const cell = (row: readonly string[], role: Role) =>
    of(role)
      .map((i) => (row[i] ?? "").trim())
      .filter((v) => v !== "")
      .join(" ");
  const nameRaw = (row: readonly string[]) => {
    const i = of("name")[0];
    return i === undefined ? "" : (row[i] ?? "");
  };
  const variables: (FileVariable & { values: FileValue[] })[] = [];
  const sections: string[] = [];
  const rowKinds = new Map<number, "variable" | "value" | "section" | "skipped">();
  let orphanValues = 0;
  let currentSection: string | undefined;
  const addSection = (name: string) => {
    if (!sections.includes(name)) sections.push(name);
    currentSection = name;
  };
  const first = settings.headerRow + settings.skipRows;
  rows.slice(first).forEach((row, i) => {
    const n = first + i + 1;
    const raw = nameRaw(row);
    const label = cell(row, "label");
    const value = { label: cell(row, "valueLabel"), code: cell(row, "valueCode"), row: n };
    const hasValue = value.label !== "" || value.code !== "";
    const section = cell(row, "section");
    if (raw.trim() !== "") {
      if (section !== "") addSection(section);
      variables.push({
        row: n,
        rawName: raw,
        label,
        description: cell(row, "description"),
        fileType: cell(row, "dataType"),
        ...(currentSection === undefined ? {} : { section: currentSection }),
        values: hasValue ? [value] : [],
      });
      rowKinds.set(n, "variable");
      return;
    }
    if (hasValue) {
      const previous = variables[variables.length - 1];
      if (continuation === "allowedValuesOfPrevious" && previous !== undefined) {
        previous.values.push(value);
        rowKinds.set(n, "value");
      } else {
        if (continuation === "allowedValuesOfPrevious") orphanValues += 1;
        rowKinds.set(n, "skipped");
      }
      return;
    }
    const others = [cell(row, "description"), cell(row, "dataType")].some((v) => v !== "");
    if (section !== "" || (label !== "" && !others)) {
      addSection(section !== "" ? section : label);
      rowKinds.set(n, "section");
      return;
    }
    rowKinds.set(n, "skipped");
  });
  return { variables, sections, rowKinds, orphanValues };
}

/** Decisions the user takes in the review. */
export interface DictionaryChoices {
  readonly tableName: string;
  readonly timeZone: string;
  /** File type → workbench type. */
  readonly typeRules: Readonly<Record<string, ColumnType>>;
  /** Variable row → type, for a variable whose type the rules do not give. */
  readonly typeOverrides: Readonly<Record<number, ColumnType>>;
  /** Variable row → what to do with values without a code. */
  readonly uncoded: Readonly<Record<number, "useLabel" | "leaveOut">>;
  /** How several values of a multiple choice appear in the data cell. */
  readonly multiSeparator: string;
}

export type DictionaryIssue =
  | {
      readonly severity: "error";
      readonly code: "tableNameMissing" | "tableNameTaken" | "noVariables" | "nameRoleMissing";
    }
  | { readonly severity: "error"; readonly code: "timeZoneMissing" | "timeZoneUnknown" }
  | { readonly severity: "error"; readonly code: "separatorMissing"; readonly count: number }
  | { readonly severity: "error"; readonly code: "typeRuleMissing"; readonly fileType: string }
  | {
      readonly severity: "error";
      readonly code: "typeMissing" | "nameInvalid" | "nameDuplicate" | "valuesWithoutCode";
      readonly row: number;
      readonly name: string;
    }
  | {
      readonly severity: "warning";
      readonly code: "nameChanged" | "valuesLeftOut" | "duplicateCodes" | "noAllowedValues";
      readonly row: number;
      readonly name: string;
    }
  | { readonly severity: "warning"; readonly code: "orphanValues"; readonly count: number };

const HAS_VALUES: ReadonlySet<ColumnType> = new Set(["categorical", "multipleChoice", "boolean"]);

/** The type of a variable: its override, or its file type's rule. */
export function typeOf(variable: FileVariable, choices: DictionaryChoices): ColumnType | undefined {
  return (
    choices.typeOverrides[variable.row] ??
    (variable.fileType === "" ? undefined : choices.typeRules[variable.fileType])
  );
}

export function dictionaryIssues(
  read: ReadDictionary,
  choices: DictionaryChoices,
  roles: Readonly<Record<string, Role>>,
  takenTableNames: readonly string[],
  isKnownTimeZone: (zone: string) => boolean,
): DictionaryIssue[] {
  const issues: DictionaryIssue[] = [];
  const table = choices.tableName.trim();
  if (!Object.values(roles).includes("name"))
    issues.push({ severity: "error", code: "nameRoleMissing" });
  if (read.variables.length === 0) issues.push({ severity: "error", code: "noVariables" });
  if (table === "") issues.push({ severity: "error", code: "tableNameMissing" });
  else if (takenTableNames.includes(table))
    issues.push({ severity: "error", code: "tableNameTaken" });
  for (const fileType of new Set(read.variables.map((v) => v.fileType)))
    if (fileType !== "" && choices.typeRules[fileType] === undefined)
      issues.push({ severity: "error", code: "typeRuleMissing", fileType });
  const multiple = read.variables.filter((v) => typeOf(v, choices) === "multipleChoice").length;
  if (multiple > 0 && choices.multiSeparator === "")
    issues.push({ severity: "error", code: "separatorMissing", count: multiple });
  if (read.variables.some((v) => typeOf(v, choices) === "dateTime")) {
    const zone = choices.timeZone.trim();
    if (zone === "") issues.push({ severity: "error", code: "timeZoneMissing" });
    else if (!isKnownTimeZone(zone)) issues.push({ severity: "error", code: "timeZoneUnknown" });
  }
  if (read.orphanValues > 0)
    issues.push({ severity: "warning", code: "orphanValues", count: read.orphanValues });
  const names = read.variables.map((v) => proposedName(v.rawName));
  for (const [i, v] of read.variables.entries()) {
    const name = names[i] ?? "";
    const at = { row: v.row, name };
    const type = typeOf(v, choices);
    if (/[\r\n]/.test(v.rawName.trim()))
      issues.push({ severity: "error", code: "nameInvalid", ...at });
    else if (names.filter((n) => n === name).length > 1)
      issues.push({ severity: "error", code: "nameDuplicate", ...at });
    if (name !== v.rawName) issues.push({ severity: "warning", code: "nameChanged", ...at });
    if (type === undefined && (v.fileType === "" || choices.typeRules[v.fileType] !== undefined))
      issues.push({ severity: "error", code: "typeMissing", ...at });
    if (type === undefined || v.values.length === 0) {
      if (type === "categorical" || type === "multipleChoice")
        issues.push({ severity: "warning", code: "noAllowedValues", ...at });
      continue;
    }
    if (!HAS_VALUES.has(type)) {
      issues.push({ severity: "warning", code: "valuesLeftOut", ...at });
      continue;
    }
    if (v.values.some((value) => value.code === "") && choices.uncoded[v.row] === undefined)
      issues.push({ severity: "error", code: "valuesWithoutCode", ...at });
    const codes = allowedValues(v, choices).map((value) => value.code);
    if (new Set(codes).size < codes.length)
      issues.push({ severity: "warning", code: "duplicateCodes", ...at });
  }
  return issues;
}

/** The allowed values of a variable under the choices; a repeated code is kept once. */
function allowedValues(variable: FileVariable, choices: DictionaryChoices) {
  const uncoded = choices.uncoded[variable.row];
  return variable.values
    .filter((value) => value.code !== "" || uncoded === "useLabel")
    .map((value) => ({
      code: value.code !== "" ? value.code : value.label,
      ...(value.label !== "" ? { label: value.label } : {}),
    }));
}

/** The import settings kept with the table. */
export interface DictionarySettings extends TableSettings {
  readonly fileName: string;
  readonly sheet?: string;
  readonly encoding?: string;
  readonly delimiter?: string;
  readonly roles: Readonly<Record<string, Role>>;
  readonly continuation: Continuation;
}

/** The new table; call it only when `dictionaryIssues` has no errors. */
export function buildDictionarySource(
  read: ReadDictionary,
  choices: DictionaryChoices,
  settings: DictionarySettings,
  newId: (kind: "source" | "column" | "section") => string,
  now: Date,
): Source {
  const sectionIds = new Map(read.sections.map((name) => [name, newId("section")]));
  const usedTypes = new Set(read.variables.map((v) => v.fileType).filter((t) => t !== ""));
  const timeZone = choices.timeZone.trim();
  const columns = read.variables.map((v, order): Column => {
    const name = proposedName(v.rawName);
    const dataType = typeOf(v, choices) ?? "string";
    const values = HAS_VALUES.has(dataType) ? allowedValues(v, choices) : [];
    const unique = values.filter(
      (value, i) => values.findIndex((x) => x.code === value.code) === i,
    );
    const sectionId = v.section === undefined ? undefined : sectionIds.get(v.section);
    const base = {
      id: newId("column"),
      name,
      ...(name !== v.rawName ? { originalName: v.rawName } : {}),
      ...(v.label === "" ? {} : { label: v.label }),
      ...(v.description === "" ? {} : { description: v.description }),
      ...(sectionId === undefined ? {} : { sectionId }),
      order,
      ...(unique.length === 0 ? {} : { allowedValues: unique }),
      provenance: { kind: "import" as const },
    };
    return dataType === "multipleChoice"
      ? {
          ...base,
          dataType,
          multiValue: { encoding: "delimited", separator: choices.multiSeparator },
        }
      : { ...base, dataType };
  });
  return {
    id: newId("source"),
    name: choices.tableName.trim(),
    ...(timeZone !== "" && columns.some((c) => c.dataType === "dateTime") ? { timeZone } : {}),
    import: {
      fileName: settings.fileName,
      ...(settings.sheet === undefined ? {} : { sheet: settings.sheet }),
      fileKind: "dictionary",
      ...(settings.delimiter === undefined ? {} : { delimiter: settings.delimiter }),
      ...(settings.encoding === undefined ? {} : { encoding: settings.encoding }),
      headerRow: settings.headerRow,
      skipRows: settings.skipRows,
      columnRoles: { ...settings.roles },
      continuationRows: settings.continuation,
      typeRules: Object.fromEntries(
        Object.entries(choices.typeRules).filter(([fileType]) => usedTypes.has(fileType)),
      ),
      importedAt: now.toISOString(),
    },
    ...(read.sections.length === 0
      ? {}
      : {
          sections: read.sections.map((name, i) => ({
            id: sectionIds.get(name) ?? newId("section"),
            name,
            order: i + 1,
          })),
        }),
    columns: columns as Source["columns"],
  };
}
