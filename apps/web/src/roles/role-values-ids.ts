/**
 * A role's fixed values and id rule (C5, C6, #31, #32). Fixed values are constant elements of the
 * role (`status = final`, a concept code), typed like a constant row's value; a coding typed by
 * hand is "not checked" until module 8's terminology checks. The id rule gives each resource a
 * stable id: fixed text, then the role's key columns, hashed into one piece or kept readable,
 * joined by a separator, at most 64 characters (integrity rule 7, normalizer `computeId`).
 */
import {
  type FhirValue,
  type Instance,
  MAX_ID_LENGTH,
  type ProjectFile,
  type Source,
  idLength,
} from "@cindermed/model";
import {
  EMPTY_VALUE,
  type ValueDraft,
  type ValueError,
  buildValue,
  draftOfValue,
  kindOfType,
} from "../values/fhir-value";

type IdRule = NonNullable<Instance["idRule"]>;
type Fixed = NonNullable<Instance["fixedValues"]>[number];

export interface FixedDraft {
  readonly path: string;
  readonly valueType: string;
  readonly value: ValueDraft;
  /** A value the fields cannot edit (a Quantity): kept as it is. */
  readonly kept?: FhirValue;
  /** The fixed value as read, until edited: saved back unchanged. */
  readonly original?: Fixed;
}

export const NEW_FIXED: FixedDraft = { path: "", valueType: "code", value: EMPTY_VALUE };

export function fixedDraftOf(fixed: Fixed): FixedDraft {
  if (fixed.value.type === "Quantity")
    return {
      path: fixed.path,
      valueType: "Quantity",
      value: EMPTY_VALUE,
      kept: fixed.value,
      original: fixed,
    };
  return {
    path: fixed.path,
    valueType: fixed.value.type,
    value: draftOfValue(fixed.value),
    original: fixed,
  };
}

export type FixedIssue = "pathMissing" | "pathRepeated" | "typeUnsupported" | ValueError;

/** The first issue of each draft, by position (paths repeated after the first are issues). */
export function fixedIssues(drafts: readonly FixedDraft[]): (FixedIssue | undefined)[] {
  const seen = new Set<string>();
  return drafts.map((draft) => {
    const path = draft.path.trim();
    if (path === "") return "pathMissing";
    if (seen.has(path)) return "pathRepeated";
    seen.add(path);
    if (draft.kept !== undefined || draft.original !== undefined) return undefined;
    const kind = kindOfType(draft.valueType);
    if (kind === undefined) return "typeUnsupported";
    const built = buildValue(kind, draft.value);
    return "error" in built ? built.error : undefined;
  });
}

/** The fixed values the drafts describe; call only when `fixedIssues` finds none. */
export function fixedValuesOf(drafts: readonly FixedDraft[]): Fixed[] {
  return drafts.flatMap((draft) => {
    const path = draft.path.trim();
    if (draft.original !== undefined) return [draft.original];
    if (draft.kept !== undefined) return [{ path, value: draft.kept }];
    const kind = kindOfType(draft.valueType);
    if (kind === undefined) return [];
    const built = buildValue(kind, draft.value);
    return "value" in built ? [{ path, value: built.value }] : [];
  });
}

/** Whether a fixed code was checked by a terminology server; codes typed here are not (yet). */
export function codeChecked(value: FhirValue): boolean | undefined {
  const coding = "coding" in value ? value.coding : "unit" in value ? value.unit : undefined;
  if (coding === undefined) return undefined;
  const status = coding.verification?.status;
  return status !== undefined && status !== "manual";
}

export interface IdRuleForm {
  readonly enabled: boolean;
  /** Fixed text, first in the id. */
  readonly literals: readonly string[];
  /** The key columns, in order. */
  readonly columns: readonly string[];
  readonly separator: string;
  readonly encoding: "hash" | "sanitize";
  readonly hashLength: number | "";
}

export function idRuleFormOf(rule: IdRule | undefined): IdRuleForm {
  return {
    enabled: rule !== undefined,
    literals: (rule?.parts ?? []).flatMap((p) => ("literal" in p ? [p.literal] : [])),
    columns: (rule?.parts ?? []).flatMap((p) => ("columnId" in p ? [p.columnId] : [])),
    separator: rule?.separator ?? "-",
    encoding: rule?.encoding ?? "hash",
    hashLength: rule?.hashLength ?? 24,
  };
}

/**
 * The id rule of the form: literals first, as the ids are built; the defaults (separator `-`,
 * hash, 24 characters) are left out, as in the project files.
 */
export function idRuleOf(form: IdRuleForm): IdRule | undefined {
  if (!form.enabled) return undefined;
  const parts = [
    ...form.literals.map((literal) => ({ literal })),
    ...form.columns.map((columnId) => ({ columnId })),
  ];
  const [first, ...rest] = parts;
  if (first === undefined) return undefined;
  return {
    parts: [first, ...rest],
    ...(form.separator === "-" ? {} : { separator: form.separator }),
    ...(form.encoding === "hash" ? {} : { encoding: form.encoding }),
    ...(form.encoding === "hash" && form.hashLength !== "" && form.hashLength !== 24
      ? { hashLength: form.hashLength }
      : {}),
  };
}

const ID_CHARACTERS = /^[A-Za-z0-9.-]*$/;

export type IdRuleIssue =
  | "noParts"
  | "literalInvalid"
  | "separatorInvalid"
  | "columnOtherTable"
  | "columnRepeated"
  | "hashLengthInvalid"
  | "tooLong";

export function idRuleIssues(form: IdRuleForm, source: Source | undefined): IdRuleIssue[] {
  if (!form.enabled) return [];
  const issues: IdRuleIssue[] = [];
  if (form.literals.length + form.columns.length === 0) issues.push("noParts");
  if (form.literals.some((l) => l === "" || !ID_CHARACTERS.test(l))) issues.push("literalInvalid");
  if (form.separator === "" || !ID_CHARACTERS.test(form.separator)) issues.push("separatorInvalid");
  if (form.columns.some((id) => source?.columns.some((c) => c.id === id) !== true))
    issues.push("columnOtherTable");
  if (new Set(form.columns).size !== form.columns.length) issues.push("columnRepeated");
  const length = form.hashLength;
  if (form.encoding === "hash" && (length === "" || length < 16 || length > 40))
    issues.push("hashLengthInvalid");
  const rule = idRuleOf(form);
  if (rule !== undefined && !issues.includes("hashLengthInvalid") && idLength(rule) > MAX_ID_LENGTH)
    issues.push("tooLong");
  return issues;
}

/**
 * The ids the rule makes, with placeholders for the data: `patient0-<24 hex characters of
 * patient_id + encounter_fo>` or `patient0-<patient_id>-<encounter_fo>`. Never a data value.
 */
export function idPreview(
  project: ProjectFile,
  form: IdRuleForm,
): { readonly text: string; readonly length: number; readonly atLeast: boolean } | undefined {
  const rule = idRuleOf(form);
  if (rule === undefined) return undefined;
  const name = (id: string) =>
    project.sources.flatMap((s) => s.columns).find((c) => c.id === id)?.name ?? id;
  const columns = form.columns.map(name);
  const tail =
    columns.length === 0
      ? []
      : form.encoding === "hash"
        ? [`<${String(form.hashLength)} hex: ${columns.join(" + ")}>`]
        : columns.map((c) => `<${c}>`);
  return {
    text: [...form.literals, ...tail].join(form.separator),
    length: idLength(rule),
    atLeast: form.encoding === "sanitize" && columns.length > 0,
  };
}
