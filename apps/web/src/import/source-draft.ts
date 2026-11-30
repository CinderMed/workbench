/**
 * From the rows of a data file to a new source table (B1, B2): the header row and the rows to
 * skip, a column per header with its inferred type, and the issues that stop or deserve a look
 * before confirming. Only the structure becomes part of the project: names, types and formats,
 * never a cell value (N1, ADR-0031).
 */
import { type ColumnType, type Source, formatHasTime, isKnownTimeZone } from "@cindermed/model";
import { type Inferred, inferColumn } from "./infer";

export interface TableSettings {
  /** The row of the headers, from 1. */
  readonly headerRow: number;
  /** Rows skipped between the headers and the data (a row of units, for example). */
  readonly skipRows: number;
}

/** A column of the file: its letter, header and values. */
export interface FileColumn {
  readonly letter: string;
  readonly header: string;
  readonly values: readonly string[];
}

/** The letters of a column (0 → A, 26 → AA). */
export function columnLetter(index: number): string {
  let letters = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return letters;
}

const blank = (row: readonly string[] | undefined) =>
  (row ?? []).every((cell) => cell.trim() === "");

/**
 * The columns of a sheet under its settings. Empty rows at the end are left out, and so is a
 * column with neither a header nor a value (a spreadsheet's unused cells).
 */
export function fileColumns(rows: readonly (readonly string[])[], settings: TableSettings) {
  const header = rows[settings.headerRow - 1] ?? [];
  const data = rows.slice(settings.headerRow + settings.skipRows);
  while (data.length > 0 && blank(data[data.length - 1])) data.pop();
  const width = Math.max(header.length, ...data.map((r) => r.length));
  const columns: FileColumn[] = [];
  for (let i = 0; i < width; i += 1) {
    const values = data.map((r) => r[i] ?? "");
    const text = header[i] ?? "";
    if (text.trim() === "" && values.every((v) => v.trim() === "")) continue;
    columns.push({ letter: columnLetter(i), header: text, values });
  }
  return { columns, rowCount: data.length };
}

/** A column as the review shows it: the name and type the user may change. */
export interface ColumnDraft {
  readonly letter: string;
  readonly header: string;
  readonly name: string;
  readonly dataType: ColumnType;
  readonly inferred: Inferred;
  /**
   * Whether the column becomes part of the table. A column without a header is left out: the
   * conversion reads columns by their header, so it could never read this one.
   */
  readonly included: boolean;
}

/**
 * The name proposed for a header: its spaces and line breaks collapsed and trimmed, because a name
 * has no outer spaces (schema `Name`). The header stays the column's original name, the alias the
 * FML reads.
 */
export const proposedName = (header: string): string => header.replace(/\s+/g, " ").trim();

export function columnDrafts(columns: readonly FileColumn[]): ColumnDraft[] {
  return columns.map((column) => {
    const inferred = inferColumn(column.values);
    return {
      letter: column.letter,
      header: column.header,
      name: proposedName(column.header),
      dataType: inferred.dataType,
      inferred,
      included: proposedName(column.header) !== "",
    };
  });
}

export type DraftIssue =
  | { readonly severity: "error"; readonly code: "tableNameMissing" | "tableNameTaken" }
  | {
      readonly severity: "error";
      readonly code: "timeZoneMissing" | "timeZoneUnknown" | "noColumns";
    }
  | {
      readonly severity: "error";
      readonly code: "nameMissing" | "nameInvalid" | "nameDuplicate";
      readonly letter: string;
    }
  | {
      readonly severity: "warning";
      readonly code: "nameChanged" | "dateAmbiguous" | "columnEmpty" | "headerMissing";
      readonly letter: string;
    };

/** Whether a name fits the schema's `Name`: one line, no outer spaces. */
const validName = (name: string) => name !== "" && !/[\r\n]/.test(name) && name.trim() === name;

/** A draft column whose values have a time, so its table needs a time zone (TIME_ZONE_MISSING). */
const needsZone = (draft: ColumnDraft) =>
  draft.dataType === "dateTime" &&
  formatHasTime(draft.dataType === draft.inferred.dataType ? draft.inferred.dateFormat : undefined);

export interface Draft {
  readonly tableName: string;
  readonly timeZone: string;
  readonly columns: readonly ColumnDraft[];
}

/** Errors block the import; warnings are shown with the columns. */
export function draftIssues(draft: Draft, takenTableNames: readonly string[]): DraftIssue[] {
  const issues: DraftIssue[] = [];
  const table = draft.tableName.trim();
  if (table === "") issues.push({ severity: "error", code: "tableNameMissing" });
  else if (takenTableNames.includes(table))
    issues.push({ severity: "error", code: "tableNameTaken" });
  const included = draft.columns.filter((c) => c.included);
  if (included.length === 0) issues.push({ severity: "error", code: "noColumns" });
  if (included.some(needsZone)) {
    const zone = draft.timeZone.trim();
    if (zone === "") issues.push({ severity: "error", code: "timeZoneMissing" });
    else if (!isKnownTimeZone(zone)) issues.push({ severity: "error", code: "timeZoneUnknown" });
  }
  const counts = new Map<string, number>();
  for (const c of included) counts.set(c.name, (counts.get(c.name) ?? 0) + 1);
  for (const c of draft.columns) {
    const letter = c.letter;
    if (proposedName(c.header) === "") {
      issues.push({ severity: "warning", code: "headerMissing", letter });
      continue;
    }
    if (!c.included) continue;
    if (c.name === "") issues.push({ severity: "error", code: "nameMissing", letter });
    else if (!validName(c.name)) issues.push({ severity: "error", code: "nameInvalid", letter });
    else if ((counts.get(c.name) ?? 0) > 1)
      issues.push({ severity: "error", code: "nameDuplicate", letter });
    if (c.name !== c.header) issues.push({ severity: "warning", code: "nameChanged", letter });
    if (c.inferred.empty === true)
      issues.push({ severity: "warning", code: "columnEmpty", letter });
    if (c.dataType === "date" && c.inferred.ambiguousDate === true)
      issues.push({ severity: "warning", code: "dateAmbiguous", letter });
  }
  return issues;
}

/** The import settings kept with the table (`Source.import`), reusable on another sheet. */
export interface ImportSettings extends TableSettings {
  readonly fileName: string;
  readonly sheet?: string;
  readonly encoding?: string;
  readonly delimiter?: string;
}

/**
 * The new table. A column keeps its header as `originalName` when its name differs, and the
 * format the inference found only while its type is the inferred one.
 */
export function buildSource(
  draft: Draft,
  settings: ImportSettings,
  newId: (kind: "source" | "column") => string,
  now: Date,
): Source {
  const timeZone = draft.timeZone.trim();
  const included = draft.columns.filter((c) => c.included);
  return {
    id: newId("source"),
    name: draft.tableName.trim(),
    ...(timeZone !== "" && included.some(needsZone) ? { timeZone } : {}),
    import: {
      fileName: settings.fileName,
      ...(settings.sheet === undefined ? {} : { sheet: settings.sheet }),
      fileKind: "data",
      ...(settings.delimiter === undefined ? {} : { delimiter: settings.delimiter }),
      ...(settings.encoding === undefined ? {} : { encoding: settings.encoding }),
      headerRow: settings.headerRow,
      skipRows: settings.skipRows,
      importedAt: now.toISOString(),
    },
    columns: included.map((c, order) => {
      const kept = c.dataType === c.inferred.dataType ? c.inferred : undefined;
      return {
        id: newId("column"),
        name: c.name,
        ...(c.header !== c.name ? { originalName: c.header } : {}),
        order,
        dataType: c.dataType,
        ...(kept?.dateFormat === undefined ? {} : { dateFormat: kept.dateFormat }),
        ...(kept?.decimalSeparator === undefined
          ? {}
          : { decimalSeparator: kept.decimalSeparator }),
      };
    }) as Source["columns"],
  };
}
