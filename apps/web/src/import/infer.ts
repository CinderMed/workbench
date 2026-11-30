/**
 * The type of a column from its values (B1, B4 later edits it), with the model's own cell parsers,
 * so an inferred type is one the normalization accepts for every value of the column. Inference
 * runs in the browser on the whole file; only its result is saved (ADR-0031). It proposes, never
 * decides: the wizard shows every type and the user can change it, and an ambiguous date format
 * is reported.
 */
import {
  canonicalText,
  parseDate,
  parseDateTime,
  parseDecimal,
  parseInteger,
} from "@cindermed/model";

/** The types inferred here; categorical and multiple choice need allowed values (B5). */
export type InferredType = "string" | "integer" | "decimal" | "date" | "dateTime" | "boolean";

export interface Inferred {
  readonly dataType: InferredType;
  readonly dateFormat?: string;
  readonly decimalSeparator?: "." | ",";
  /** `dd/MM` and `MM/dd` both fit every value: the format chosen needs a check. */
  readonly ambiguousDate?: boolean;
  /** No value in the file. */
  readonly empty?: boolean;
}

/** Date formats tried, in order; the first that fits every value wins. */
export const DATE_FORMATS = [
  "yyyy-MM-dd",
  "dd/MM/yyyy",
  "MM/dd/yyyy",
  "dd-MM-yyyy",
  "dd.MM.yyyy",
  "yyyy/MM/dd",
] as const;

/** Date and time formats tried, in order. */
export const DATE_TIME_FORMATS = [
  "yyyy-MM-ddTHH:mm:ss",
  "yyyy-MM-dd HH:mm:ss",
  "yyyy-MM-ddTHH:mm",
  "yyyy-MM-dd HH:mm",
  "dd/MM/yyyy HH:mm:ss",
  "dd/MM/yyyy HH:mm",
] as const;

/** Words read as booleans. `0`/`1` are integers: a flag column is typed by the user. */
const BOOLEAN_WORDS: ReadonlySet<string> = new Set(["true", "false", "yes", "no", "y", "n"]);

/** The ISO default formats are left out of the column, as the schema's defaults. */
const DEFAULT_FORMATS: ReadonlySet<string> = new Set(["yyyy-MM-dd", "yyyy-MM-ddTHH:mm:ss"]);

export function inferColumn(cells: readonly string[]): Inferred {
  const values = cells.map(canonicalText).filter((v) => v !== "");
  if (values.length === 0) return { dataType: "string", empty: true };
  const all = (test: (value: string) => boolean) => values.every(test);

  if (all((v) => BOOLEAN_WORDS.has(v.toLowerCase()))) return { dataType: "boolean" };
  // A leading zero (`007`) is a code, not a number: it would be lost.
  if (all((v) => parseInteger(v) !== undefined && !/^[+-]?0\d/.test(v)))
    return { dataType: "integer" };
  for (const separator of [".", ","] as const)
    if (all((v) => parseDecimal(v, separator) !== undefined && !/^[+-]?0\d/.test(v)))
      return separator === "."
        ? { dataType: "decimal" }
        : { dataType: "decimal", decimalSeparator: "," };

  const fits = DATE_FORMATS.filter((format) => all((v) => parseDate(v, format) !== undefined));
  const date = fits[0];
  if (date !== undefined) {
    const ambiguous = fits.includes("dd/MM/yyyy") && fits.includes("MM/dd/yyyy");
    return {
      dataType: "date",
      ...(DEFAULT_FORMATS.has(date) ? {} : { dateFormat: date }),
      ...(ambiguous ? { ambiguousDate: true } : {}),
    };
  }
  const dateTime = DATE_TIME_FORMATS.find((format) =>
    all((v) => /\d{2}:\d{2}/.test(v) && parseDateTime(v, format) !== undefined),
  );
  if (dateTime !== undefined)
    return {
      dataType: "dateTime",
      ...(DEFAULT_FORMATS.has(dateTime) ? {} : { dateFormat: dateTime }),
    };
  return { dataType: "string" };
}
