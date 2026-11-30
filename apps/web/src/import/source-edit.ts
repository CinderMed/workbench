/**
 * Manual editing of a source table (B6; mock-up screen 2): variables added, renamed, deleted,
 * moved to a section, duplicated, merged and split, and sections added and renamed. Each edit
 * becomes store changes (one batch, all or nothing), with the version each object was read at.
 *
 * Merge and split are dictionary fixes (decided 2026-11-30): merging two entries that describe the
 * same data column keeps one, combines their values and points every reference at it; splitting
 * an entry that is really several data columns adds new columns beside it. Neither changes how a
 * data value is read.
 */
import { type Column, type ProjectFile, type Source, objectKey } from "@cindermed/model";
import type { StoreChange } from "../storage/project-store";

type Versions = ReadonlyMap<string, string>;

/** An update with the version the object was read at. */
function update(
  kind: "column" | "source" | "mapping" | "instance" | "sourceRelation",
  id: string,
  value: unknown,
  versions: Versions,
): StoreChange {
  const readVersion = versions.get(objectKey(kind, id));
  return {
    op: "update",
    kind,
    id,
    value,
    ...(readVersion === undefined ? {} : { readVersion }),
  } as StoreChange;
}

/** Whether a value holds a string equal to `id` anywhere inside it. */
function mentions(value: unknown, id: string): boolean {
  if (value === id) return true;
  if (Array.isArray(value)) return value.some((v) => mentions(v, id));
  if (typeof value === "object" && value !== null)
    return Object.values(value).some((v) => mentions(v, id));
  return false;
}

/** A copy of a value with every string equal to `from` replaced by `to`. */
function replaced<T>(value: T, from: string, to: string): T {
  if (value === from) return to as T;
  if (Array.isArray(value)) return value.map((v: unknown) => replaced(v, from, to)) as T;
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, replaced(v, from, to)]),
    ) as T;
  return value;
}

/**
 * What uses a column: mapping rows, roles and table relations. Column ids are unique opaque ids
 * (`col_…`), so any field holding one refers to that column.
 */
export function columnUses(project: ProjectFile, columnId: string) {
  return {
    mappings: project.mappings.filter((m) => mentions(m, columnId)),
    instances: project.instances.filter((i) => mentions(i, columnId)),
    relations: (project.sourceRelations ?? []).filter((r) => mentions(r, columnId)),
  };
}

/** The number of mapping rows, roles and relations that use a column. */
export function countUses(project: ProjectFile, columnId: string): number {
  const uses = columnUses(project, columnId);
  return uses.mappings.length + uses.instances.length + uses.relations.length;
}

/** A name not taken in the table: `name`, else `name_2`, `name_3`, … */
export function freeName(source: Source, name: string): string {
  const taken = new Set(source.columns.map((c) => c.name));
  if (!taken.has(name)) return name;
  for (let n = 2; ; n += 1) if (!taken.has(`${name}_${String(n)}`)) return `${name}_${String(n)}`;
}

export type NameIssue = "nameMissing" | "nameInvalid" | "nameTaken";

/** Whether a new name can be given to a column of the table (other than `columnId`). */
export function nameIssue(source: Source, name: string, columnId?: string): NameIssue | undefined {
  if (name === "") return "nameMissing";
  if (name.trim() !== name || /[\r\n]/.test(name)) return "nameInvalid";
  if (source.columns.some((c) => c.name === name && c.id !== columnId)) return "nameTaken";
  return undefined;
}

const nextOrder = (source: Source) =>
  Math.max(-1, ...source.columns.map((c, i) => c.order ?? i)) + 1;

/** A variable created by hand, at the end of the table. */
export function addColumn(
  source: Source,
  fields: { name: string; dataType: Column["dataType"]; sectionId?: string },
  id: string,
): StoreChange {
  const base = {
    id,
    name: fields.name,
    ...(fields.sectionId === undefined || fields.sectionId === ""
      ? {}
      : { sectionId: fields.sectionId }),
    order: nextOrder(source),
    provenance: { kind: "user" as const },
  };
  const value: Column =
    fields.dataType === "multipleChoice"
      ? {
          ...base,
          dataType: "multipleChoice",
          multiValue: { encoding: "delimited", separator: "," },
        }
      : { ...base, dataType: fields.dataType };
  return { op: "create", kind: "column", parentId: source.id, value };
}

/**
 * A new name. The name the data file uses stays as `originalName`, the alias the FML reads, unless
 * the column was created by hand (it has no name in a data file yet). Back to the original name,
 * the alias is no longer needed.
 */
export function renameColumn(column: Column, name: string, versions: Versions): StoreChange {
  const original =
    column.originalName ?? (column.provenance?.kind === "user" ? undefined : column.name);
  const value: Column = { ...column, name };
  if (original === undefined || original === name) delete value.originalName;
  else value.originalName = original;
  return update("column", column.id, value, versions);
}

/** The column moved to a section, or out of every section. */
export function moveColumn(column: Column, sectionId: string, versions: Versions): StoreChange {
  const value: Column = { ...column };
  if (sectionId === "") delete value.sectionId;
  else value.sectionId = sectionId;
  return update("column", column.id, value, versions);
}

/** A copy created by hand, with a free name and no alias. */
export function duplicateColumn(source: Source, column: Column, id: string): StoreChange {
  const value: Column = {
    ...structuredClone(column),
    id,
    name: freeName(source, `${column.name}_copy`),
    order: nextOrder(source),
    provenance: { kind: "user" },
  };
  delete value.originalName;
  delete value.review;
  return { op: "create", kind: "column", parentId: source.id, value };
}

/** The column deleted. What used it stays, and validation reports it until fixed. */
export function deleteColumn(column: Column, versions: Versions): StoreChange {
  const readVersion = versions.get(objectKey("column", column.id));
  return {
    op: "delete",
    kind: "column",
    id: column.id,
    ...(readVersion === undefined ? {} : { readVersion }),
  };
}

/** The table with a new section at the end. */
export function addSection(
  source: Source,
  name: string,
  id: string,
  versions: Versions,
): StoreChange {
  const sections = source.sections ?? [];
  const order = Math.max(0, ...sections.map((s) => s.order ?? 0)) + 1;
  return update(
    "source",
    source.id,
    { ...source, sections: [...sections, { id, name, order }] },
    versions,
  );
}

/** The table with a section renamed. */
export function renameSection(
  source: Source,
  sectionId: string,
  name: string,
  versions: Versions,
): StoreChange {
  const sections = (source.sections ?? []).map((s) => (s.id === sectionId ? { ...s, name } : s));
  return update("source", source.id, { ...source, sections }, versions);
}

/**
 * Two entries that describe the same data column become one: `keep` stays with the values of both
 * (its own first; a code it lacks is added), its empty label and description filled from `other`,
 * and every mapping row, role, relation and row key that used `other` now uses `keep`. Then
 * `other` is deleted.
 */
export function mergeColumns(
  project: ProjectFile,
  keep: Column,
  other: Column,
  versions: Versions,
): StoreChange[] {
  const values = [...(keep.allowedValues ?? [])];
  for (const value of other.allowedValues ?? [])
    if (!values.some((v) => v.code === value.code)) values.push(value);
  const merged: Column = { ...keep };
  if (values.length > 0) merged.allowedValues = values;
  if ((merged.label ?? "").trim() === "" && other.label !== undefined) merged.label = other.label;
  if ((merged.description ?? "").trim() === "" && other.description !== undefined)
    merged.description = other.description;
  if (merged.sectionId === undefined && other.sectionId !== undefined)
    merged.sectionId = other.sectionId;
  const changes: StoreChange[] = [update("column", keep.id, merged, versions)];
  const uses = columnUses(project, other.id);
  for (const row of uses.mappings)
    changes.push(update("mapping", row.id, replaced(row, other.id, keep.id), versions));
  for (const role of uses.instances)
    changes.push(update("instance", role.id, replaced(role, other.id, keep.id), versions));
  for (const relation of uses.relations)
    changes.push(
      update("sourceRelation", relation.id, replaced(relation, other.id, keep.id), versions),
    );
  for (const table of project.sources)
    if (table.rowKey?.includes(other.id)) {
      const rowKey = [...new Set(table.rowKey.map((id) => (id === other.id ? keep.id : id)))];
      changes.push(update("source", table.id, { ...table, rowKey }, versions));
    }
  changes.push(deleteColumn(other, versions));
  return changes;
}

/**
 * An entry that is really several data columns: one new column per name, with the entry's type,
 * values, section and description, created by hand. The entry stays, and so do the mapping rows
 * that use it.
 */
export function splitColumn(
  source: Source,
  column: Column,
  names: readonly string[],
  newId: () => string,
): StoreChange[] {
  let order = nextOrder(source);
  return names.map((name) => {
    const value: Column = {
      ...structuredClone(column),
      id: newId(),
      name,
      order: order++,
      provenance: { kind: "user" },
    };
    delete value.originalName;
    delete value.review;
    return { op: "create", kind: "column", parentId: source.id, value };
  });
}

/** Names typed for a split, one per line or separated by commas; empty parts skipped. */
export function splitNames(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((n) => n.trim())
    .filter((n) => n !== "");
}
