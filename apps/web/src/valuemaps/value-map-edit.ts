/**
 * The value map editor (E1, #44): a map from the values of a source column to FHIR codes (or to
 * a `code` or `boolean` value), with what to do for each value (E6, #48): use the code, skip the
 * resource, set other elements instead, or leave the element out; a used code can also set other
 * elements. The editor works on drafts, text fields as typed, and builds the map back only when
 * nothing blocks saving.
 *
 * Strict: a value outside the column's allowed values, a repeated value or an incomplete target is
 * reported, never dropped or guessed. Values are stored in canonical form (NFC, trimmed), as the
 * integrity rules compare them. An entry left as it was is saved back exactly as it was; a coding
 * typed or changed here is `manual`: entered by hand, not checked by a terminology server.
 */
import {
  type Coding,
  type Column,
  type MappingRow,
  type ProjectFile,
  type ValueMap,
  type ValueMapEntry,
  canonicalText,
  objectKey,
  rowValueMaps,
} from "@cindermed/model";
import { isCanonical, proposedValueMapName } from "../import/code-table";
import {
  type FixedDraft,
  type FixedIssue,
  fixedDraftOf,
  fixedIssues,
  fixedValuesOf,
} from "../roles/role-values-ids";
import type { StoreChange } from "../storage/project-store";

type Versions = ReadonlyMap<string, string>;
export type ValueMapTarget = ValueMap["target"];

export const VALUE_MAP_TARGETS: readonly ValueMapTarget[] = [
  "CodeableConcept",
  "Coding",
  "code",
  "boolean",
  "Quantity.unit",
];

/** What a value does (E6): use the code, skip the resource, set other elements, leave out. */
export type EntryAction = ValueMapEntry["action"]["kind"];
const ACTIONS: readonly EntryAction[] = ["use", "skipInstance", "setElement", "absent"];

/**
 * The actions offered for a target. A unit (`Quantity.unit`) only gives the unit of a quantity:
 * setting other elements from it is not offered (an entry saved with them keeps them).
 */
export function actionsFor(target: ValueMapTarget, current?: EntryAction): EntryAction[] {
  return ACTIONS.filter(
    (action) => action !== "setElement" || target !== "Quantity.unit" || current === action,
  );
}

/** Whether the elements a value sets (`also`, `set`) can be edited for this target. */
export const setsElements = (target: ValueMapTarget): boolean => target !== "Quantity.unit";

export interface EntryDraft {
  /** A key that stays with the entry while it is edited (React lists, focus). */
  readonly key: string;
  readonly sourceValue: string;
  readonly sourceLabel: string;
  readonly action: EntryAction;
  /** The coding, for the targets CodeableConcept, Coding and Quantity.unit. */
  readonly system: string;
  readonly code: string;
  readonly display: string;
  /** The value, for the targets code and boolean ("true" or "false"). */
  readonly value: string;
  readonly description: string;
  /**
   * The elements the value sets: `set` of a `setElement` action, `also` of a `use` action. They
   * stay while the action changes, and count only for those two.
   */
  readonly set: readonly FixedDraft[];
  /**
   * Not typed by hand: imported from a file (E1b) or chosen in a code search (E2). Its coding is
   * saved without a verification status (not checked yet), not as `manual`. Typing in its code
   * fields makes it a code entered by hand.
   */
  readonly untyped?: boolean;
  /** The entry as it was saved, kept for what the editor does not show. */
  readonly original?: ValueMapEntry;
}

export interface ValueMapDraft {
  readonly name: string;
  readonly target: ValueMapTarget;
  readonly description: string;
  readonly entries: readonly EntryDraft[];
}

/** Whether the target is a coding (system, code, display) rather than a plain value. */
export const takesCoding = (target: ValueMapTarget): boolean =>
  target !== "code" && target !== "boolean";

const isCoding = (target: ValueMapEntry["target"]): target is Coding =>
  target !== undefined && "code" in target;

export function entryDraft(entry: ValueMapEntry, key: string): EntryDraft {
  const coding = isCoding(entry.target) ? entry.target : undefined;
  const value =
    entry.target !== undefined && "value" in entry.target ? String(entry.target.value) : "";
  return {
    key,
    sourceValue: entry.sourceValue,
    sourceLabel: entry.sourceLabel ?? "",
    action: entry.action.kind,
    system: coding?.system ?? "",
    code: coding?.code ?? "",
    display: coding?.display ?? "",
    value,
    description: entry.description ?? "",
    set: (entry.action.kind === "setElement"
      ? entry.action.set
      : entry.action.kind === "use"
        ? (entry.action.also ?? [])
        : []
    ).map(fixedDraftOf),
    original: entry,
  };
}

/** An empty entry, to use a code for the value (and label) given. */
export function newEntryDraft(key: string, sourceValue = "", sourceLabel = ""): EntryDraft {
  return {
    key,
    sourceValue,
    sourceLabel,
    action: "use",
    system: "",
    code: "",
    display: "",
    value: "",
    description: "",
    set: [],
  };
}

export function valueMapDraft(valueMap: ValueMap): ValueMapDraft {
  return {
    name: valueMap.name,
    target: valueMap.target,
    description: valueMap.description ?? "",
    entries: valueMap.entries.map((entry, i) => entryDraft(entry, `e${String(i)}`)),
  };
}

/** The allowed values of a column that are not missing values, in the column's order. */
export function columnValues(column: Column): { code: string; label: string }[] {
  const missing = new Set((column.missingValues ?? []).map(canonicalText));
  const seen = new Set<string>();
  return (column.allowedValues ?? []).flatMap((allowed) => {
    const code = canonicalText(allowed.code);
    if (code === "" || missing.has(code) || seen.has(code)) return [];
    seen.add(code);
    return [{ code, label: allowed.label ?? "" }];
  });
}

/**
 * The draft of a new map: one entry for each allowed value of the column when one is given, or a
 * single empty entry (a map has at least one).
 */
export function newValueMapDraft(
  name: string,
  target: ValueMapTarget,
  description: string,
  column?: Column,
): ValueMapDraft {
  const values = column === undefined ? [] : columnValues(column);
  return {
    name,
    target,
    description,
    entries:
      values.length === 0
        ? [newEntryDraft("e0")]
        : values.map((v, i) => newEntryDraft(`e${String(i)}`, v.code, v.label)),
  };
}

export type EntryIssue =
  | "sourceValueMissing"
  | "sourceValueRepeated"
  | "systemMissing"
  | "systemInvalid"
  | "codeMissing"
  | "valueMissing"
  | "booleanInvalid"
  | "setMissing"
  | "setInvalid";

export type MapIssue = "nameInvalid" | "nameTaken" | "noEntries" | "entriesInvalid";

export interface ValueMapCheck {
  readonly issues: readonly MapIssue[];
  /** The first issue of each entry, by position. */
  readonly entries: readonly (EntryIssue | undefined)[];
}

const VALUE_MAP_NAME = /^[a-z][A-Za-z0-9]*$/;

export type SetIssue = FixedIssue | "notTopLevel";

/**
 * The first issue of each element a value sets. Only top-level elements of the role (`status`,
 * `priority`) can be set: the generator writes `res.status = …` and nothing deeper.
 */
export function setIssues(set: readonly FixedDraft[]): (SetIssue | undefined)[] {
  return fixedIssues(set).map((issue, i) => {
    if (issue === "pathMissing" || issue === "pathRepeated") return issue;
    const path = set[i]?.path.trim() ?? "";
    return TOP_LEVEL.test(path) ? issue : "notTopLevel";
  });
}

const TOP_LEVEL = /^[a-z][A-Za-z0-9]*$/;

function targetIssue(draft: EntryDraft, target: ValueMapTarget): EntryIssue | undefined {
  const setInvalid = () => setIssues(draft.set).some((issue) => issue !== undefined);
  if (draft.action === "setElement") {
    if (draft.set.length === 0) return "setMissing";
    return setInvalid() ? "setInvalid" : undefined;
  }
  if (draft.action !== "use") return undefined;
  if (takesCoding(target)) {
    const system = draft.system.trim();
    if (system === "") return "systemMissing";
    if (!isCanonical(system)) return "systemInvalid";
    if (draft.code.trim() === "") return "codeMissing";
  } else {
    const value = draft.value.trim();
    if (value === "") return "valueMissing";
    if (target === "boolean" && value !== "true" && value !== "false") return "booleanInvalid";
  }
  return setInvalid() ? "setInvalid" : undefined;
}

/**
 * What blocks saving the map. Names are compared without case: two maps whose names differ only
 * in case would give ConceptMaps that clash on a file system that ignores case.
 */
export function valueMapCheck(
  project: ProjectFile,
  draft: ValueMapDraft,
  valueMapId?: string,
): ValueMapCheck {
  const issues: MapIssue[] = [];
  const name = draft.name.trim();
  if (!VALUE_MAP_NAME.test(name)) issues.push("nameInvalid");
  else if (
    project.valueMaps.some(
      (v) => v.id !== valueMapId && v.name.toLowerCase() === name.toLowerCase(),
    )
  )
    issues.push("nameTaken");
  if (draft.entries.length === 0) issues.push("noEntries");

  const seen = new Set<string>();
  const entries = draft.entries.map((entry): EntryIssue | undefined => {
    const value = canonicalText(entry.sourceValue);
    if (value === "") return "sourceValueMissing";
    if (seen.has(value)) return "sourceValueRepeated";
    seen.add(value);
    return targetIssue(entry, draft.target);
  });
  if (entries.some((issue) => issue !== undefined)) issues.push("entriesInvalid");
  return { issues, entries };
}

/** The saved coding of the entry, when its fields still hold it (unchanged in the editor). */
function savedCoding(draft: EntryDraft): Coding | undefined {
  const original = draft.original?.target;
  return isCoding(original) &&
    original.system === draft.system.trim() &&
    original.code === draft.code.trim() &&
    (original.display ?? "") === draft.display.trim()
    ? original
    : undefined;
}

/** What the terminology check said of a saved code (E4); `unchecked` when it has no result. */
export type CodeCheck =
  | { readonly status: "verified" | "notFound" | "manual" | "unchecked" }
  | { readonly status: "displayMismatch"; readonly serverDisplay?: string };

/**
 * The check of the entry's code as saved, or undefined when there is none to show: no code, or a
 * code changed in the editor, which is checked again when the map is saved.
 */
export function codeCheck(draft: EntryDraft): CodeCheck | undefined {
  const saved = draft.action === "use" ? savedCoding(draft) : undefined;
  if (saved === undefined) return undefined;
  const verification = saved.verification;
  if (verification === undefined) return { status: "unchecked" };
  if (verification.status !== "displayMismatch") return { status: verification.status };
  return verification.serverDisplay === undefined
    ? { status: "displayMismatch" }
    : { status: "displayMismatch", serverDisplay: verification.serverDisplay };
}

function codingOf(draft: EntryDraft): Coding {
  const saved = savedCoding(draft);
  if (saved !== undefined) return saved;
  const system = draft.system.trim();
  const code = draft.code.trim();
  const display = draft.display.trim();
  return {
    system,
    code,
    ...(display === "" ? {} : { display }),
    ...(draft.untyped === true ? {} : { verification: { status: "manual" as const } }),
  };
}

function actionOf(draft: EntryDraft): ValueMapEntry["action"] {
  const action = builtAction(draft);
  const original = draft.original?.action;
  return original !== undefined && sameValue(action, original) ? original : action;
}

function builtAction(draft: EntryDraft): ValueMapEntry["action"] {
  const set = fixedValuesOf(draft.set);
  if (draft.action === "setElement") {
    const [first, ...rest] = set;
    if (first === undefined) throw new Error("a setElement action sets at least one element");
    return { kind: "setElement", set: [first, ...rest] };
  }
  if (draft.action === "use")
    return set.length === 0 ? { kind: "use" } : { kind: "use", also: set };
  return { kind: draft.action };
}

/** Whether two JSON values are the same, whatever the order of their keys. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  return (
    keysA.length === keysB.length &&
    keysA.every((key) =>
      sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
}

/** The elements a value sets, in words: `status = unknown, priority = routine`. */
export function setSummary(set: readonly FixedDraft[]): string {
  return set
    .map((item) => {
      const value =
        item.kept !== undefined
          ? item.valueType
          : item.value.code !== ""
            ? item.value.code
            : item.value.value;
      return `${item.path.trim()} = ${value.trim()}`;
    })
    .join(", ");
}

/** The entry of the draft; call only when `valueMapCheck` finds no issue for it. */
export function entryOf(draft: EntryDraft, target: ValueMapTarget): ValueMapEntry {
  if (draft.original !== undefined && unchanged(draft, draft.original, target))
    return draft.original;
  const label = draft.sourceLabel.trim();
  const description = draft.description.trim();
  const value = draft.value.trim();
  const entry: ValueMapEntry = {
    sourceValue: canonicalText(draft.sourceValue),
    ...(label === "" ? {} : { sourceLabel: label }),
    ...(draft.action !== "use"
      ? {}
      : {
          target: takesCoding(target)
            ? codingOf(draft)
            : { value: target === "boolean" ? value === "true" : value },
        }),
    action: actionOf(draft),
    ...(description === "" ? {} : { description }),
  };
  return entry;
}

const FIELDS = ["sourceValue", "sourceLabel", "action", "description"] as const;

/** Whether the draft shows its entry as it was saved, under the same kind of target. */
function unchanged(draft: EntryDraft, original: ValueMapEntry, target: ValueMapTarget): boolean {
  const before = entryDraft(original, draft.key);
  if (FIELDS.some((field) => draft[field] !== before[field])) return false;
  if (!sameValue(builtAction(draft), original.action)) return false;
  if (draft.action !== "use") return true;
  return takesCoding(target)
    ? isCoding(original.target) &&
        draft.system === before.system &&
        draft.code === before.code &&
        draft.display === before.display
    : original.target !== undefined &&
        "value" in original.target &&
        typeof original.target.value === (target === "boolean" ? "boolean" : "string") &&
        draft.value === before.value;
}

/**
 * The map of the draft; call only when `valueMapCheck` finds no issue. What the editor does not
 * show (provenance, review) is kept from the map as it was; a new map is the user's.
 */
export function valueMapOf(draft: ValueMapDraft, id: string, previous?: ValueMap): ValueMap {
  const [first, ...rest] = draft.entries.map((entry) => entryOf(entry, draft.target));
  if (first === undefined) throw new Error("a value map has at least one entry");
  const description = draft.description.trim();
  return {
    id,
    name: draft.name.trim(),
    ...(description === "" ? {} : { description }),
    target: draft.target,
    entries: [first, ...rest],
    ...(previous === undefined
      ? { provenance: { kind: "user" as const } }
      : {
          ...(previous.provenance === undefined ? {} : { provenance: previous.provenance }),
          ...(previous.review === undefined ? {} : { review: previous.review }),
        }),
  };
}

export interface ValueMapUse {
  readonly row: MappingRow;
  readonly column: Column | undefined;
}

/** The mapping rows that use the map, each with the column it reads the values from. */
export function valueMapUses(project: ProjectFile, valueMapId: string): ValueMapUse[] {
  const columns = new Map(project.sources.flatMap((s) => s.columns.map((c) => [c.id, c] as const)));
  return project.mappings.flatMap((row) =>
    rowValueMaps(row)
      .filter((use) => use.valueMapId === valueMapId)
      .map((use) => ({
        row,
        column: use.columnId === undefined ? undefined : columns.get(use.columnId),
      })),
  );
}

/** What coverage needs of a use: the column the values come from. */
type ColumnUse = Pick<ValueMapUse, "column">;

const distinctColumns = (uses: readonly ColumnUse[]): Column[] => [
  ...new Map(
    uses.flatMap((u) => (u.column === undefined ? [] : [[u.column.id, u.column] as const])),
  ).values(),
];

/**
 * The allowed values of the columns using the map that no entry covers (integrity rule 6,
 * `VALUE_MAP_INCOMPLETE`), in column order, each once.
 */
export function uncoveredValues(
  uses: readonly ColumnUse[],
  draft: ValueMapDraft,
): { code: string; label: string }[] {
  const covered = new Set(draft.entries.map((e) => canonicalText(e.sourceValue)));
  const found = new Map<string, string>();
  for (const column of distinctColumns(uses)) {
    for (const value of columnValues(column)) {
      if (!covered.has(value.code) && !found.has(value.code)) found.set(value.code, value.label);
    }
  }
  return [...found].map(([code, label]) => ({ code, label }));
}

/**
 * The entries whose value is not an allowed (or missing) value of a column using the map (rule 6,
 * `VALUE_MAP_SOURCE_VALUE_UNKNOWN`), by position. Columns without allowed values are not judged.
 */
export function unknownValues(uses: readonly ColumnUse[], draft: ValueMapDraft): boolean[] {
  // One set per column, so a map of thousands of entries stays quick (E1b).
  const allowed = distinctColumns(uses).flatMap((column) =>
    column.allowedValues === undefined
      ? []
      : [
          new Set(
            [...column.allowedValues.map((a) => a.code), ...(column.missingValues ?? [])].map(
              canonicalText,
            ),
          ),
        ],
  );
  return draft.entries.map((entry) => {
    const value = canonicalText(entry.sourceValue);
    if (value === "") return false;
    return allowed.some((values) => !values.has(value));
  });
}

export interface ColumnFit {
  /** The allowed values of the column that the map has no entry for. */
  readonly missing: readonly string[];
  /** How many entries are for values the column does not allow. */
  readonly unknown: number;
}

/**
 * How a map fits a column, to reuse it there (E5): the column's allowed values without an entry
 * and the entries the column does not allow. Undefined for a column without allowed values,
 * which cannot be judged.
 */
export function columnFit(valueMap: ValueMap, column: Column): ColumnFit | undefined {
  if (column.allowedValues === undefined) return undefined;
  const draft = valueMapDraft(valueMap);
  const uses = [{ column }];
  return {
    missing: uncoveredValues(uses, draft).map((v) => v.code),
    unknown: unknownValues(uses, draft).filter(Boolean).length,
  };
}

/** A name for a new map of a column that no other map has: `painCodes`, then `painCodes2`. */
export function freeValueMapName(project: ProjectFile, columnName: string): string {
  const base = proposedValueMapName(columnName);
  const taken = new Set(project.valueMaps.map((v) => v.name.toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}${String(n)}`;
  return name;
}

/** The draft with an entry added for each value given, labels as the column has them. */
export function withValues(
  draft: ValueMapDraft,
  values: readonly { code: string; label: string }[],
  newKey: () => string,
): ValueMapDraft {
  return {
    ...draft,
    entries: [...draft.entries, ...values.map((v) => newEntryDraft(newKey(), v.code, v.label))],
  };
}

/**
 * The draft with an `absent` entry for each value given (E1b): the values the map does not cover
 * are treated as missing, which satisfies the coverage rule (`VALUE_MAP_INCOMPLETE`) in one step.
 */
export function withAbsent(
  draft: ValueMapDraft,
  values: readonly { code: string; label: string }[],
  newKey: () => string,
): ValueMapDraft {
  return {
    ...draft,
    entries: [
      ...draft.entries,
      ...values.map((v) => ({
        ...newEntryDraft(newKey(), v.code, v.label),
        action: "absent" as const,
      })),
    ],
  };
}

export function createValueMap(valueMap: ValueMap): StoreChange {
  return { op: "create", kind: "valueMap", value: valueMap };
}

export function updateValueMap(valueMap: ValueMap, versions: Versions): StoreChange {
  const readVersion = versions.get(objectKey("valueMap", valueMap.id));
  return {
    op: "update",
    kind: "valueMap",
    id: valueMap.id,
    value: valueMap,
    ...(readVersion === undefined ? {} : { readVersion }),
  };
}

/** The map deleted; the rows that used it stay, and validation reports them. */
export function deleteValueMap(valueMap: ValueMap, versions: Versions): StoreChange {
  const readVersion = versions.get(objectKey("valueMap", valueMap.id));
  return {
    op: "delete",
    kind: "valueMap",
    id: valueMap.id,
    ...(readVersion === undefined ? {} : { readVersion }),
  };
}
