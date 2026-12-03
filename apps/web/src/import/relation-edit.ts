/**
 * Relations between tables (B11, #110): a table points to another by pairing its columns with the
 * other table's key columns (`MotuKnee.AnonymousID → MotuPatient.AnonymousID`). A reference to a
 * role of the other table uses the relation (`via`): the id of the target resource is rebuilt from
 * the columns of the pointing table that the relation pairs with the target's id rule columns
 * (integrity rule 5, the generator's id fields).
 */
import {
  type Column,
  type Instance,
  type ProjectFile,
  type Source,
  type SourceRelation,
  objectKey,
} from "@cindermed/model";
import type { StoreChange } from "../storage/project-store";

type Versions = ReadonlyMap<string, string>;
type Cardinality = NonNullable<SourceRelation["cardinality"]>;

export interface Pair {
  /** A column of the pointing table (`from`), or "" while not chosen. */
  readonly from: string;
  /** A column of the table pointed to (`to`), or "" while not chosen. */
  readonly to: string;
}

export interface RelationForm {
  readonly fromSourceId: string;
  readonly toSourceId: string;
  readonly pairs: readonly Pair[];
  readonly cardinality: Cardinality;
}

const sourceOf = (project: ProjectFile, id: string) => project.sources.find((s) => s.id === id);

/**
 * The pairs proposed when the tables are chosen: the key of the table pointed to (its row key),
 * each paired with the pointing table's column of the same name when there is exactly one.
 * Nothing is guessed beyond the name: an unmatched key column stays to be chosen.
 */
export function proposedPairs(project: ProjectFile, fromId: string, toId: string): Pair[] {
  const from = sourceOf(project, fromId);
  const to = sourceOf(project, toId);
  const key = to?.rowKey ?? [];
  if (to === undefined || key.length === 0) return [{ from: "", to: "" }];
  return key.map((toColumn) => {
    const name = to.columns.find((c) => c.id === toColumn)?.name.toLowerCase();
    const same = (from?.columns ?? []).filter((c) => c.name.toLowerCase() === name);
    return { from: same.length === 1 && same[0] !== undefined ? same[0].id : "", to: toColumn };
  });
}

/** The form for a new relation: the first two tables, the second pointed to by the first. */
export function newRelationForm(project: ProjectFile): RelationForm {
  const fromSourceId = project.sources[0].id;
  const toSourceId = project.sources.find((s) => s.id !== fromSourceId)?.id ?? "";
  return {
    fromSourceId,
    toSourceId,
    pairs: proposedPairs(project, fromSourceId, toSourceId),
    cardinality: "manyToOne",
  };
}

export function relationFormOf(relation: SourceRelation): RelationForm {
  return {
    fromSourceId: relation.from.sourceId,
    toSourceId: relation.to.sourceId,
    pairs: relation.from.columnIds.map((from, i) => ({ from, to: relation.to.columnIds[i] ?? "" })),
    cardinality: relation.cardinality ?? "manyToOne",
  };
}

export type RelationIssue =
  | "tableMissing"
  | "sameTable"
  | "noPairs"
  | "pairIncomplete"
  | "columnRepeated"
  | "typeMismatch"
  | "relationExists";

export interface RelationCheck {
  /** Issues of the whole relation, in this order. */
  readonly issues: readonly RelationIssue[];
  /** The first issue of each pair, by position. */
  readonly pairs: readonly (RelationIssue | undefined)[];
}

const columnOf = (source: Source | undefined, id: string): Column | undefined =>
  source?.columns.find((c) => c.id === id);

/**
 * What blocks saving the relation. The pairs make the two sides the same length by construction;
 * each pair needs a column on both sides, of the same type: the ids are made from the normalized
 * values, so an `integer` 7 and a `string` "007" would never meet. Strict: no type is converted.
 */
export function relationCheck(
  project: ProjectFile,
  form: RelationForm,
  relationId?: string,
): RelationCheck {
  const from = sourceOf(project, form.fromSourceId);
  const to = sourceOf(project, form.toSourceId);
  const issues: RelationIssue[] = [];
  if (from === undefined || to === undefined) issues.push("tableMissing");
  else if (from.id === to.id) issues.push("sameTable");
  if (form.pairs.length === 0) issues.push("noPairs");

  const seenFrom = new Set<string>();
  const seenTo = new Set<string>();
  const pairs = form.pairs.map((pair): RelationIssue | undefined => {
    if (pair.from === "" || pair.to === "") return "pairIncomplete";
    const a = columnOf(from, pair.from);
    const b = columnOf(to, pair.to);
    if (a === undefined || b === undefined) return "pairIncomplete";
    const repeated = seenFrom.has(pair.from) || seenTo.has(pair.to);
    seenFrom.add(pair.from);
    seenTo.add(pair.to);
    if (repeated) return "columnRepeated";
    if (a.dataType !== b.dataType) return "typeMismatch";
    return undefined;
  });
  for (const issue of pairs) if (issue !== undefined && !issues.includes(issue)) issues.push(issue);

  if (issues.length === 0) {
    const same = (project.sourceRelations ?? []).some(
      (r) =>
        r.id !== relationId &&
        r.from.sourceId === form.fromSourceId &&
        r.to.sourceId === form.toSourceId &&
        JSON.stringify(r.from.columnIds) === JSON.stringify(form.pairs.map((p) => p.from)) &&
        JSON.stringify(r.to.columnIds) === JSON.stringify(form.pairs.map((p) => p.to)),
    );
    if (same) issues.push("relationExists");
  }
  return { issues, pairs };
}

/** The relation of the form; call only when `relationCheck` finds no issue. */
export function relationOf(form: RelationForm, id: string): SourceRelation {
  const [first, ...rest] = form.pairs;
  if (first === undefined) throw new Error("a relation pairs at least one column");
  return {
    id,
    from: { sourceId: form.fromSourceId, columnIds: [first.from, ...rest.map((p) => p.from)] },
    to: { sourceId: form.toSourceId, columnIds: [first.to, ...rest.map((p) => p.to)] },
    ...(form.cardinality === "manyToOne" ? {} : { cardinality: form.cardinality }),
  };
}

/** The mapping rows that reference a role of another table through the relation (`via`). */
export function relationUses(project: ProjectFile, relationId: string) {
  return project.mappings.filter(
    (m) => m.transform.kind === "reference" && m.transform.via === relationId,
  );
}

/**
 * The roles of the table pointed to whose ids the relation cannot rebuild: their id rule uses a
 * column that the relation does not pair (a reference to them through it breaks rule 5).
 */
export function unreachableRoles(project: ProjectFile, form: RelationForm): Instance[] {
  const paired = new Set(form.pairs.map((p) => p.to));
  return project.instances.filter(
    (role) =>
      role.sourceId === form.toSourceId &&
      (role.idRule?.parts ?? []).some((p) => "columnId" in p && !paired.has(p.columnId)),
  );
}

/** `HospitalStay (patient_id) → MotuPatient (patient_id)`, with the current names. */
export function relationText(project: ProjectFile, relation: SourceRelation) {
  const side = (set: SourceRelation["from"]) => {
    const source = sourceOf(project, set.sourceId);
    const columns = set.columnIds.map((id) => columnOf(source, id)?.name ?? id).join(", ");
    return { table: source?.name ?? set.sourceId, columns };
  };
  return { from: side(relation.from), to: side(relation.to) };
}

export function createRelation(relation: SourceRelation): StoreChange {
  return { op: "create", kind: "sourceRelation", value: relation };
}

export function updateRelation(relation: SourceRelation, versions: Versions): StoreChange {
  const readVersion = versions.get(objectKey("sourceRelation", relation.id));
  return {
    op: "update",
    kind: "sourceRelation",
    id: relation.id,
    value: relation,
    ...(readVersion === undefined ? {} : { readVersion }),
  };
}

/** The relation deleted; the references that used it stay, and validation reports them. */
export function deleteRelation(relation: SourceRelation, versions: Versions): StoreChange {
  const readVersion = versions.get(objectKey("sourceRelation", relation.id));
  return {
    op: "delete",
    kind: "sourceRelation",
    id: relation.id,
    ...(readVersion === undefined ? {} : { readVersion }),
  };
}
