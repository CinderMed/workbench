/**
 * Editing one column of a source table (B4, B5): its type with the fields that go with it, label,
 * section, semantic description, formats, missing values and allowed values. A column stays valid
 * for the project format whatever the user changes: fields of another type are dropped, a multiple
 * choice gets its encoding, and everything that would be invalid is reported before saving.
 */
import { type Column, type ColumnType, formatHasTime, isKnownTimeZone } from "@cindermed/model";

export type AllowedValue = NonNullable<Column["allowedValues"]>[number];

/**
 * The column with another type. Date formats stay only on dates and date-times, the decimal
 * separator on decimals, the time zone on date-times; a multiple choice gets a delimited encoding
 * (the separator given), and loses it when it becomes something else. Allowed values are kept.
 */
export function withType(column: Column, dataType: ColumnType, separator = ","): Column {
  const next: Column = { ...column, dataType };
  if (dataType !== "date" && dataType !== "dateTime") delete next.dateFormat;
  if (dataType !== "dateTime") delete next.timeZone;
  if (dataType !== "decimal") delete next.decimalSeparator;
  if (dataType !== "multipleChoice") delete next.multiValue;
  else if (column.dataType !== "multipleChoice" || next.multiValue === undefined)
    next.multiValue = { encoding: "delimited", separator };
  return next;
}

/**
 * Allowed values pasted as text: `1, yes | 0, no`, or one value per line. A value is its code, then
 * a comma or a tab and its label; a code alone has no label. Empty parts are skipped.
 */
export function parsePastedValues(text: string): AllowedValue[] {
  return text
    .split(/\||\r?\n/)
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map((part) => {
      const at = part.search(/[,\t]/);
      if (at < 0) return { code: part };
      const code = part.slice(0, at).trim();
      const label = part.slice(at + 1).trim();
      return label === "" ? { code } : { code, label };
    });
}

/** Pasted values added to the column's: a code already there gets the pasted label. */
export function addValues(
  current: readonly AllowedValue[],
  pasted: readonly AllowedValue[],
): AllowedValue[] {
  const result = current.map((v) => ({ ...v }));
  for (const value of pasted) {
    const found = result.find((v) => v.code === value.code);
    if (found === undefined) result.push({ ...value });
    else if (value.label !== undefined) found.label = value.label;
  }
  return result;
}

export type ColumnIssue =
  | "nameMissing"
  | "nameInvalid"
  | "dateFormatInvalid"
  | "timeZoneUnknown"
  | "separatorMissing"
  | "valueCodeMissing"
  | "valueCodeRepeated";

/** A date format has `yyyy`; a date's format has no time (`HH`, `mm`, `ss`). */
export function dateFormatValid(format: string, dataType: "date" | "dateTime"): boolean {
  if (!format.includes("yyyy")) return false;
  return dataType === "dateTime" || !formatHasTime(format);
}

/** What stops the column from being saved. */
export function columnIssues(column: Column): ColumnIssue[] {
  const issues: ColumnIssue[] = [];
  if (column.name === "") issues.push("nameMissing");
  else if (column.name.trim() !== column.name || /[\r\n]/.test(column.name))
    issues.push("nameInvalid");
  if (
    (column.dataType === "date" || column.dataType === "dateTime") &&
    column.dateFormat !== undefined &&
    !dateFormatValid(column.dateFormat, column.dataType)
  )
    issues.push("dateFormatInvalid");
  if (column.timeZone !== undefined && !isKnownTimeZone(column.timeZone))
    issues.push("timeZoneUnknown");
  if (column.multiValue?.encoding === "delimited" && column.multiValue.separator === "")
    issues.push("separatorMissing");
  const codes = (column.allowedValues ?? []).map((v) => v.code);
  if (codes.some((c) => c.trim() === "")) issues.push("valueCodeMissing");
  if (new Set(codes).size < codes.length) issues.push("valueCodeRepeated");
  return issues;
}

/**
 * The column as it is saved: empty optional texts removed (an empty label, description or format
 * is no value), and an empty list of allowed or missing values left out.
 */
export function cleanColumn(column: Column): Column {
  const next: Column = { ...column };
  const blank = (text: string | undefined) => text?.trim() === "";
  if (blank(next.label)) delete next.label;
  if (blank(next.description)) delete next.description;
  if (blank(next.dateFormat)) delete next.dateFormat;
  if (blank(next.timeZone)) delete next.timeZone;
  if (blank(next.sectionId)) delete next.sectionId;
  if (next.allowedValues !== undefined) {
    const values = next.allowedValues.map((v): AllowedValue => ({
      code: v.code,
      ...(v.label === undefined || v.label.trim() === "" ? {} : { label: v.label }),
      ...(v.description === undefined || v.description.trim() === ""
        ? {}
        : { description: v.description }),
    }));
    if (values.length === 0) delete next.allowedValues;
    else next.allowedValues = values;
  }
  if (next.missingValues?.length === 0) delete next.missingValues;
  return next;
}
