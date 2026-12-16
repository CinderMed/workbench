/**
 * Shape shared by every validation level (schema, integrity, FHIR, quality).
 * Codes are stable, so clients can key on them (specification, "Project validation").
 */

export type Severity = "error" | "warning";

/** Kind of object a result points to; the grid uses it with `id` to highlight the right cell. */
export type ObjectKind =
  | "project"
  | "source"
  | "section"
  | "column"
  | "sourceRelation"
  | "instance"
  | "mapping"
  | "valueMap"
  | "valueMapEntry"
  | "template"
  | "normalization"
  | "manifest";

/**
 * The change a check proposes to make a row valid (D7 quick fix, #194), next to its message:
 * clients apply it or open an editor on it, never parse the message.
 */
export type ResultFix =
  /** A conversion (`cast`) of the column to this type. */
  | { readonly kind: "cast"; readonly to: string }
  /** The quantity transform: a unit still has to be chosen. */
  | { readonly kind: "quantity" }
  /** A value map whose target is the element's type; with `eachValue`, one repetition per value. */
  | { readonly kind: "valueMap"; readonly target: string; readonly eachValue?: boolean };

export interface ValidationResult {
  severity: Severity;
  /** Stable machine-readable code, e.g. `SCHEMA_VIOLATION`, `DUPLICATE_ID`. */
  code: string;
  objectKind: ObjectKind;
  /** Internal id of the object, when the result points to one. */
  id?: string;
  /** Dotted path of the offending field inside the object, e.g. `multiplicity.kind`. */
  field?: string;
  message: string;
  /** The fix the check proposes, when it knows one (D7, #194). */
  fix?: ResultFix;
}

/** True when no result has severity `error` (warnings do not block). */
export function isValid(results: readonly ValidationResult[]): boolean {
  return results.every((result) => result.severity !== "error");
}
