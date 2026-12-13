/**
 * The codes of a project object (E4): every Coding, wherever it sits — a value map entry's target,
 * a role's fixed value, a constant, a column's or a quantity's unit, a CodeableConcept's codings.
 * A Coding is recognised by its shape: an object with a string `system` and `code` and no other
 * fields than a Coding's. A Quantity (it has `value` or `unit`) is not a Coding.
 */
import type { Coding } from "../generated/project.js";

const CODING_KEYS: ReadonlySet<string> = new Set([
  "system",
  "version",
  "code",
  "display",
  "verification",
]);

/** True when the value has the shape of a Coding with a system and a code. */
export function isCoding(value: unknown): value is Coding {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record["system"] === "string" &&
    typeof record["code"] === "string" &&
    Object.keys(record).every((key) => CODING_KEYS.has(key))
  );
}

/** A Coding found in an object, with its dotted path from the object (`entries.3.target`). */
export interface FoundCoding {
  readonly coding: Coding;
  readonly field: string;
}

/** Every Coding in the value, in document order, with its path. */
export function codingsIn(value: unknown, field = ""): FoundCoding[] {
  if (isCoding(value)) return [{ coding: value, field }];
  if (typeof value !== "object" || value === null) return [];
  const join = (key: string) => (field === "" ? key : `${field}.${key}`);
  if (Array.isArray(value)) return value.flatMap((item, i) => codingsIn(item, join(String(i))));
  return Object.entries(value).flatMap(([key, item]) => codingsIn(item, join(key)));
}

/** The identity of a Coding for a check: what a terminology server is asked about. */
export function codingKey(coding: Coding): string {
  return [coding.system, coding.version ?? "", coding.code, coding.display ?? ""].join("\u001f");
}
