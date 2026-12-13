/**
 * Bulk import of value map entries (E1b, #112): the rows of a CSV, TSV or Excel file become
 * entries, one per source value, with its label, code (system, code, display, or a plain value for
 * `code` and `boolean` maps) and action. The file holds codes and labels, never data rows
 * (ADR-0031). The entries merge into the map (same source value: replaced; new: added) or replace
 * its entries; nothing is saved until the map is.
 *
 * Strict: a row without a source value, with an unknown action or without the code its action
 * needs is reported with its row number, and so is a source value repeated with different
 * content; the import waits until the file or the choices are fixed. Rows repeated with the same
 * content count once.
 */
import { type ProjectFile, canonicalText } from "@cindermed/model";
import {
  type EntryAction,
  type EntryDraft,
  type EntryIssue,
  type ValueMapDraft,
  type ValueMapTarget,
  newEntryDraft,
  takesCoding,
  valueMapCheck,
} from "./value-map-edit";

/** Which column of the file (by position) holds each part of an entry. */
export interface EntryColumns {
  readonly sourceValue?: number;
  readonly sourceLabel?: number;
  readonly system?: number;
  /** The code of a coding, or the value of a `code` or `boolean` map. */
  readonly code?: number;
  readonly display?: number;
  readonly action?: number;
}

export const ENTRY_PARTS = [
  "sourceValue",
  "sourceLabel",
  "system",
  "code",
  "display",
  "action",
] as const;
export type EntryPart = (typeof ENTRY_PARTS)[number];

const PROPOSALS: Readonly<Record<EntryPart, RegExp>> = {
  sourceValue: /^(source ?value|source|value|source ?code|local ?code|item ?id|itemid)$/i,
  sourceLabel: /^(source ?label|label|name|description|text|title)$/i,
  system: /^(system|code ?system|target ?system|codesystem)$/i,
  code: /^(code|target ?code|target|concept|concept ?id|loinc|snomed)$/i,
  display: /^(display|target ?display|preferred ?term|term)$/i,
  action: /^(action|kind)$/i,
};

/** The columns proposed from the headers, each column used once, in the order of the parts. */
export function proposeEntryColumns(headers: readonly string[]): EntryColumns {
  const used = new Set<number>();
  const columns: Partial<Record<EntryPart, number>> = {};
  for (const part of ENTRY_PARTS) {
    const index = headers.findIndex((h, i) => !used.has(i) && PROPOSALS[part].test(h.trim()));
    if (index >= 0) {
      columns[part] = index;
      used.add(index);
    }
  }
  return columns;
}

/** The words of the action column; an empty cell means `use`. */
const ACTION_WORDS: Readonly<Record<string, EntryAction>> = {
  "": "use",
  use: "use",
  skip: "skipInstance",
  skipinstance: "skipInstance",
  absent: "absent",
};

export type RowIssue = EntryIssue | "actionUnknown";

export interface ImportedEntry {
  /** The row of the file, from 1, as a spreadsheet shows it. */
  readonly row: number;
  readonly draft: EntryDraft;
}

export interface ReadEntries {
  readonly entries: readonly ImportedEntry[];
  /** The first issue of each row that has one, in file order. */
  readonly issues: readonly { readonly row: number; readonly issue: RowIssue }[];
  /** Rows that repeat an earlier row's value with the same content: counted once. */
  readonly repeated: number;
  /** Source values repeated with different content, with their rows. */
  readonly conflicts: readonly { readonly value: string; readonly rows: readonly number[] }[];
}

const contentOf = (d: EntryDraft) =>
  JSON.stringify([d.sourceLabel, d.action, d.system, d.code, d.display, d.value]);

/**
 * The entries of the file's rows after the header row (row 1). `fixedSystem` is the code system
 * of every coding when no column gives one.
 */
export function readEntries(
  project: ProjectFile,
  rows: readonly (readonly string[])[],
  columns: EntryColumns,
  fixedSystem: string,
  target: ValueMapTarget,
): ReadEntries {
  const cell = (row: readonly string[], part: EntryPart) => {
    const index = columns[part];
    return index === undefined ? "" : (row[index] ?? "").trim();
  };
  const entries: ImportedEntry[] = [];
  const issues: { row: number; issue: RowIssue }[] = [];
  const first = new Map<string, ImportedEntry>();
  const conflicts = new Map<string, number[]>();
  let repeated = 0;

  rows.slice(1).forEach((row, i) => {
    const number = i + 2;
    if (row.every((c) => c.trim() === "")) return;
    const word = cell(row, "action").toLowerCase();
    const action = ACTION_WORDS[word];
    if (action === undefined) {
      issues.push({ row: number, issue: "actionUnknown" });
      return;
    }
    const code = cell(row, "code");
    const coding = takesCoding(target);
    const draft: EntryDraft = {
      ...newEntryDraft(`i${String(number)}`, cell(row, "sourceValue"), cell(row, "sourceLabel")),
      action,
      ...(coding
        ? {
            system: columns.system === undefined ? fixedSystem.trim() : cell(row, "system"),
            code,
            display: cell(row, "display"),
          }
        : { value: code }),
      imported: true,
    };
    const value = canonicalText(draft.sourceValue);
    const earlier = first.get(value);
    if (value !== "" && earlier !== undefined) {
      if (contentOf(earlier.draft) === contentOf(draft)) repeated += 1;
      else conflicts.set(value, [...(conflicts.get(value) ?? [earlier.row]), number]);
      return;
    }
    const entry = { row: number, draft };
    if (value !== "") first.set(value, entry);
    entries.push(entry);
  });

  // The checks of the editor, on the imported entries alone.
  const check = valueMapCheck(project, {
    name: "imported",
    target,
    description: "",
    entries: entries.map((e) => e.draft),
  });
  check.entries.forEach((issue, i) => {
    const entry = entries[i];
    if (issue !== undefined && entry !== undefined) issues.push({ row: entry.row, issue });
  });
  issues.sort((a, b) => a.row - b.row);

  return {
    entries,
    issues,
    repeated,
    conflicts: [...conflicts].map(([value, at]) => ({ value, rows: at })),
  };
}

export type ImportMode = "merge" | "replace";

export interface Merged {
  readonly draft: ValueMapDraft;
  readonly added: number;
  /** Entries of the map whose content the file changes (merge). */
  readonly changed: number;
  /** Entries of the map the file leaves as they are (merge) or removes (replace). */
  readonly kept: number;
  readonly removed: number;
}

/**
 * The map's draft with the imported entries. Merge: an entry with the same source value is
 * replaced (keeping its place), a new value is added at the end, the others stay. Replace: the
 * imported entries only.
 */
export function mergeEntries(
  draft: ValueMapDraft,
  imported: readonly EntryDraft[],
  mode: ImportMode,
): Merged {
  if (mode === "replace")
    return {
      draft: { ...draft, entries: [...imported] },
      added: imported.length,
      changed: 0,
      kept: 0,
      removed: draft.entries.length,
    };
  const byValue = new Map(imported.map((e) => [canonicalText(e.sourceValue), e]));
  const used = new Set<string>();
  let changed = 0;
  const entries = draft.entries.map((entry) => {
    const value = canonicalText(entry.sourceValue);
    const replacement = byValue.get(value);
    if (replacement === undefined || used.has(value)) return entry;
    used.add(value);
    if (contentOf({ ...entry, sourceValue: value }) === contentOf(replacement)) return entry;
    changed += 1;
    return { ...replacement, key: entry.key };
  });
  const added = imported.filter((e) => !used.has(canonicalText(e.sourceValue)));
  return {
    draft: { ...draft, entries: [...entries, ...added] },
    added: added.length,
    changed,
    kept: draft.entries.length - changed,
    removed: 0,
  };
}
