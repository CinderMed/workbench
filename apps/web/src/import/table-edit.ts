/**
 * The tables of a project (B11): several tables, such as patients, stays and events, each with its
 * own column dictionary. A table's name, description and row key are edited here, and a table is
 * deleted with its columns. Relations between tables are declared with the roles (module 6).
 */
import { type ProjectFile, type Source, objectKey } from "@cindermed/model";
import type { StoreChange } from "../storage/project-store";

type Versions = ReadonlyMap<string, string>;

/** Whether a value holds one of `ids` anywhere inside it. */
function mentions(value: unknown, ids: ReadonlySet<string>): boolean {
  if (typeof value === "string") return ids.has(value);
  if (Array.isArray(value)) return value.some((v) => mentions(v, ids));
  if (typeof value === "object" && value !== null)
    return Object.values(value).some((v) => mentions(v, ids));
  return false;
}

/**
 * What uses a table: mapping rows, roles and relations that name the table or one of its
 * columns. Table and column ids are unique opaque ids, so any field holding one refers to it.
 */
export function tableUses(project: ProjectFile, source: Source) {
  const ids = new Set([source.id, ...source.columns.map((c) => c.id)]);
  return {
    mappings: project.mappings.filter((m) => mentions(m, ids)),
    instances: project.instances.filter((i) => mentions(i, ids)),
    relations: (project.sourceRelations ?? []).filter((r) => mentions(r, ids)),
  };
}

export type TableNameIssue = "tableNameMissing" | "tableNameInvalid" | "tableNameTaken";

/** Whether a name can be given to a table of the project (other than `sourceId`). */
export function tableNameIssue(
  project: ProjectFile,
  name: string,
  sourceId?: string,
): TableNameIssue | undefined {
  if (name === "") return "tableNameMissing";
  if (name.trim() !== name || /[\r\n]/.test(name)) return "tableNameInvalid";
  if (project.sources.some((s) => s.name === name && s.id !== sourceId)) return "tableNameTaken";
  return undefined;
}

/**
 * A row key from the columns checked, in key order: the columns already in the key keep their
 * place (their order makes the deterministic ids), new ones follow in the table's order.
 */
export function chosenKey(source: Source, checked: ReadonlySet<string>): string[] {
  const kept = (source.rowKey ?? []).filter((id) => checked.has(id));
  const added = source.columns
    .map((c) => c.id)
    .filter((id) => checked.has(id) && !kept.includes(id));
  return [...kept, ...added];
}

export interface TableFields {
  readonly name: string;
  readonly description: string;
  readonly rowKey: readonly string[];
}

/** The table with a new name, description and row key; its columns are objects of their own. */
export function updateTable(source: Source, fields: TableFields, versions: Versions): StoreChange {
  const next: Partial<Source> = { ...source, name: fields.name };
  delete next.columns;
  const description = fields.description.trim();
  if (description === "") delete next.description;
  else next.description = description;
  if (fields.rowKey.length === 0) delete next.rowKey;
  else next.rowKey = [...fields.rowKey];
  const readVersion = versions.get(objectKey("source", source.id));
  return {
    op: "update",
    kind: "source",
    id: source.id,
    value: next as Omit<Source, "columns">,
    ...(readVersion === undefined ? {} : { readVersion }),
  };
}

/**
 * The table deleted with its columns. What used it stays, and validation reports it until fixed,
 * as for a deleted column. A project keeps at least one table.
 */
export function deleteTable(source: Source, versions: Versions): StoreChange {
  const readVersion = versions.get(objectKey("source", source.id));
  return {
    op: "delete",
    kind: "source",
    id: source.id,
    ...(readVersion === undefined ? {} : { readVersion }),
  };
}

/** Whether two row keys differ (order included: it makes the ids). */
export const keyChanged = (before: readonly string[] | undefined, after: readonly string[]) =>
  JSON.stringify(before ?? []) !== JSON.stringify(after);
