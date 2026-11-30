/**
 * Code tables (B3, #111): a dictionary with one row per allowed value of a column, such as MIMIC-IV
 * `d_labitems` (itemid, label, …). The import sets the allowed values (code and label) of a column
 * already in the project and can create a draft value map from the codes to a code system. It
 * reads only codes and labels, never data rows (ADR-0031).
 */
import type { Column, ValueMap } from "@cindermed/model";
import type { DictionaryColumn } from "./dictionary";
import type { TableSettings } from "./source-draft";

/** Which column of the file holds the codes, the labels and, optionally, the code system. */
export interface CodeColumns {
  readonly code?: number;
  readonly label?: number;
  readonly system?: number;
}

/** Columns proposed from the headers: `…id` or `code` for codes, `label`/`name`/`display` for labels. */
export function proposeCodeColumns(columns: readonly DictionaryColumn[]): CodeColumns {
  const find = (test: RegExp) => columns.find((c) => test.test(c.header))?.index;
  const code = find(/^(code|value|id|.*id|.*_code|.*code)$/i);
  const label = columns.find(
    (c) => c.index !== code && /^(label|name|display|description|text|title)$/i.test(c.header),
  )?.index;
  const system = find(/^(system|code ?system|codesystem)$/i);
  return {
    ...(code === undefined ? {} : { code }),
    ...(label === undefined ? {} : { label }),
    ...(system === undefined ? {} : { system }),
  };
}

export interface CodeEntry {
  readonly code: string;
  readonly label: string;
  readonly system: string;
  readonly row: number;
}

export interface ReadCodeTable {
  /** The codes in file order, each once (the first row of a repeated code). */
  readonly entries: readonly CodeEntry[];
  readonly emptyCodes: number;
  /** Codes repeated in the file. */
  readonly repeated: number;
  /** Repeated codes whose label differs. */
  readonly conflicting: readonly string[];
}

export function readCodeTable(
  rows: readonly (readonly string[])[],
  settings: TableSettings,
  columns: CodeColumns,
): ReadCodeTable {
  const entries: CodeEntry[] = [];
  const seen = new Map<string, CodeEntry>();
  const conflicting = new Set<string>();
  let emptyCodes = 0;
  let repeated = 0;
  const first = settings.headerRow + settings.skipRows;
  if (columns.code === undefined) return { entries, emptyCodes, repeated, conflicting: [] };
  const at = (row: readonly string[], index: number | undefined) =>
    index === undefined ? "" : (row[index] ?? "").trim();
  rows.slice(first).forEach((row, i) => {
    if (row.every((cell) => cell.trim() === "")) return;
    const entry = {
      code: at(row, columns.code),
      label: at(row, columns.label),
      system: at(row, columns.system),
      row: first + i + 1,
    };
    if (entry.code === "") {
      emptyCodes += 1;
      return;
    }
    const before = seen.get(entry.code);
    if (before !== undefined) {
      repeated += 1;
      if (before.label !== entry.label) conflicting.add(entry.code);
      return;
    }
    seen.set(entry.code, entry);
    entries.push(entry);
  });
  return { entries, emptyCodes, repeated, conflicting: [...conflicting] };
}

/** Decisions the user takes on the codes step. */
export interface CodeChoices {
  readonly sourceId: string;
  readonly columnId: string;
  /** `merge` keeps the column's other values; `replace` keeps only the table's. */
  readonly mode: "merge" | "replace";
  readonly valueMap: boolean;
  readonly valueMapName: string;
  readonly valueMapTarget: "CodeableConcept" | "Coding";
  /** The code system of every code, when the file has no system column. */
  readonly system: string;
}

export type CodeIssue =
  | {
      readonly severity: "error";
      readonly code:
        | "codeColumnMissing"
        | "noCodes"
        | "targetMissing"
        | "systemMissing"
        | "systemInvalid"
        | "valueMapNameInvalid"
        | "valueMapNameTaken";
    }
  | {
      readonly severity: "warning";
      readonly code: "emptyCodes" | "repeatedCodes" | "conflictingLabels";
      readonly count: number;
    }
  | { readonly severity: "warning"; readonly code: "typeChanges"; readonly from: string };

const VALUE_MAP_NAME = /^[a-z][A-Za-z0-9]*$/;

/** Whether a text is an absolute URI, as a code system's canonical URL is. */
export function isCanonical(text: string): boolean {
  if (/\s/.test(text)) return false;
  try {
    return new URL(text).protocol !== "";
  } catch {
    return /^urn:[a-z0-9][a-z0-9-]{0,31}:\S+$/i.test(text);
  }
}

/** A value map name from a column name: `itemid` → `itemidCodes`, `lab_item` → `labItemCodes`. */
export function proposedValueMapName(columnName: string): string {
  const words = columnName.split(/[^A-Za-z0-9]+/).filter((w) => w !== "");
  const camel = words
    .map((w, i) =>
      i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(),
    )
    .join("");
  const base = /^[a-z]/.test(camel) ? camel : `codes${camel}`;
  return `${base}Codes`;
}

export function codeTableIssues(
  read: ReadCodeTable,
  columns: CodeColumns,
  choices: CodeChoices,
  target: Column | undefined,
  takenValueMapNames: readonly string[],
): CodeIssue[] {
  const issues: CodeIssue[] = [];
  if (columns.code === undefined) issues.push({ severity: "error", code: "codeColumnMissing" });
  else if (read.entries.length === 0) issues.push({ severity: "error", code: "noCodes" });
  if (target === undefined) issues.push({ severity: "error", code: "targetMissing" });
  else if (target.dataType !== "categorical" && target.dataType !== "multipleChoice")
    issues.push({ severity: "warning", code: "typeChanges", from: target.dataType });
  if (choices.valueMap) {
    if (columns.system === undefined) {
      const system = choices.system.trim();
      if (system === "") issues.push({ severity: "error", code: "systemMissing" });
      else if (!isCanonical(system)) issues.push({ severity: "error", code: "systemInvalid" });
    } else if (read.entries.some((e) => e.system === "" || !isCanonical(e.system)))
      issues.push({ severity: "error", code: "systemInvalid" });
    const name = choices.valueMapName.trim();
    if (!VALUE_MAP_NAME.test(name)) issues.push({ severity: "error", code: "valueMapNameInvalid" });
    else if (takenValueMapNames.includes(name))
      issues.push({ severity: "error", code: "valueMapNameTaken" });
  }
  if (read.emptyCodes > 0)
    issues.push({ severity: "warning", code: "emptyCodes", count: read.emptyCodes });
  if (read.repeated > 0)
    issues.push({ severity: "warning", code: "repeatedCodes", count: read.repeated });
  if (read.conflicting.length > 0)
    issues.push({ severity: "warning", code: "conflictingLabels", count: read.conflicting.length });
  return issues;
}

/** What happens to each value: new, its label changed, kept as it was, or removed (replace). */
export interface CodeChanges {
  readonly added: number;
  readonly relabelled: number;
  readonly unchanged: number;
  readonly removed: number;
}

/** The column's allowed values after the import. A value's description is kept. */
export function mergedValues(
  target: Column,
  read: ReadCodeTable,
  mode: CodeChoices["mode"],
): { values: NonNullable<Column["allowedValues"]>; changes: CodeChanges } {
  const existing = target.allowedValues ?? [];
  const byCode = new Map(existing.map((v) => [v.code, v]));
  const fromTable = new Set(read.entries.map((e) => e.code));
  let added = 0;
  let relabelled = 0;
  let unchanged = 0;
  const imported = read.entries.map((e) => {
    const before = byCode.get(e.code);
    if (before === undefined) added += 1;
    else if ((before.label ?? "") !== e.label) relabelled += 1;
    else unchanged += 1;
    return {
      code: e.code,
      ...(e.label === "" ? {} : { label: e.label }),
      ...(before?.description === undefined ? {} : { description: before.description }),
    };
  });
  const others = existing.filter((v) => !fromTable.has(v.code));
  const values =
    mode === "merge"
      ? [
          ...existing.map((v) => imported.find((i) => i.code === v.code) ?? v),
          ...imported.filter((i) => !byCode.has(i.code)),
        ]
      : imported;
  return {
    values,
    changes: { added, relabelled, unchanged, removed: mode === "replace" ? others.length : 0 },
  };
}

/** The column with its new allowed values; categorical unless it is a multiple choice. */
export function updatedColumn(
  target: Column,
  values: NonNullable<Column["allowedValues"]>,
): Column {
  if (target.dataType === "multipleChoice") return { ...target, allowedValues: values };
  const updated: Column = { ...target, dataType: "categorical", allowedValues: values };
  // Formats of the old type no longer apply.
  delete updated.dateFormat;
  delete updated.decimalSeparator;
  delete updated.timeZone;
  return updated;
}

/** The draft value map: each code to itself in the code system, its label as the display. */
export function draftValueMap(
  read: ReadCodeTable,
  choices: CodeChoices,
  id: string,
  column: Column,
): ValueMap {
  const fixed = choices.system.trim();
  return {
    id,
    name: choices.valueMapName.trim(),
    description: `Codes of ${column.name}, imported from a code table.`,
    target: choices.valueMapTarget,
    entries: read.entries.map((e) => ({
      sourceValue: e.code,
      ...(e.label === "" ? {} : { sourceLabel: e.label }),
      target: {
        system: e.system !== "" ? e.system : fixed,
        code: e.code,
        ...(e.label === "" ? {} : { display: e.label }),
      },
      action: { kind: "use" as const },
    })) as ValueMap["entries"],
    provenance: { kind: "import" },
    review: { status: "draft" },
  };
}
