/**
 * References between roles (F1–F3, #33–#35). A reference row points from a role's element (such
 * as `Observation.subject`) to another role; the id of the target resource is rebuilt from the
 * current record with the target's id rule (integrity rule 5), through a relation (`via`) when
 * the target is in another table.
 *
 * F3, resolution across multiplicities (ADR-0032): the id rule says what a resource is made once
 * per. A resource points to one target when the target's id columns (seen from the role's table,
 * through the relation) are among the role's own id columns: a per-visit Observation (patient +
 * visit) points to the visit's Encounter (patient + visit). A Condition made once per patient
 * does not point to "the" Encounter, even in a table with one row per patient: its id does not
 * say which visit it belongs to.
 */
import {
  type Instance,
  type MappingRow,
  type ProjectFile,
  type SourceRelation,
  nextRowCode,
  objectKey,
} from "@cindermed/model";
import type { ReferenceTargets, TreeNode } from "@cindermed/fhir-defs";
import type { StoreChange } from "../storage/project-store";

/** The context slots of a role (C3) and the resource type each one points to. */
export const SLOTS = [
  { slot: "patient", key: "patientInstanceId", type: "Patient", elements: ["subject", "patient"] },
  { slot: "encounter", key: "encounterInstanceId", type: "Encounter", elements: ["encounter"] },
] as const;

export type Slot = (typeof SLOTS)[number]["slot"];

/** The element of a role's resource that each context slot fills, when the resource has one. */
export type ContextElements = Partial<Record<Slot, string>>;

const REFERENCE_TYPES: ReadonlySet<string> = new Set(["Reference", "CodeableReference"]);

/** Whether the targets of a Reference element allow a resource type. */
export const allows = (targets: ReferenceTargets, type: string) =>
  targets.any || targets.resourceTypes.includes(type);

/**
 * The elements the context fills: `subject` (or else `patient`) when it may point to a Patient,
 * `encounter` when it may point to an Encounter. Only top-level Reference elements count; an
 * element the definitions do not have is never guessed.
 */
export function contextElements(
  nodes: readonly TreeNode[],
  targetsOf: (name: string) => ReferenceTargets | undefined,
): ContextElements {
  const found: ContextElements = {};
  for (const { slot, type, elements } of SLOTS) {
    const name = elements.find((element) => {
      const node = nodes.find((n) => n.name === element && n.choice === undefined);
      if (!node?.types.some((t) => REFERENCE_TYPES.has(t.code))) return false;
      const targets = targetsOf(element);
      return targets !== undefined && allows(targets, type);
    });
    if (name !== undefined) found[slot] = name;
  }
  return found;
}

type IdColumns = readonly string[];

const idColumns = (role: Pick<Instance, "idRule">): IdColumns | undefined =>
  role.idRule?.parts.flatMap((p) => ("columnId" in p ? [p.columnId] : []));

/** Why a reference cannot be resolved, or resolves to several targets. */
export type ResolutionIssue =
  /** The role or the target has no id rule: no id to rebuild. */
  | "noIdRule"
  /** The target is in another table and no relation from this table provides its id columns. */
  | "noRelation"
  /** Several relations provide them: the relation is chosen by hand. */
  | "severalRelations"
  /** The rows of one resource of the role can point to different targets (F3). */
  | "notDetermined";

export type Resolution =
  | { readonly ok: true; readonly via?: string }
  | { readonly ok: false; readonly issue: ResolutionIssue };

type RoleShape = Pick<Instance, "sourceId" | "idRule">;

/**
 * The relations a reference from `role`'s table to `target`'s table can use: from the role's table
 * to the target's, providing every id column of the target (rule 5), in the order of the project.
 */
export function usableRelations(
  project: ProjectFile,
  role: RoleShape,
  target: Instance,
): SourceRelation[] {
  const columns = idColumns(target) ?? [];
  return (project.sourceRelations ?? []).filter(
    (r) =>
      r.from.sourceId === role.sourceId &&
      r.to.sourceId === target.sourceId &&
      columns.every((c) => r.to.columnIds.includes(c)),
  );
}

/** Whether every resource of `role` points to one target (F3), through `relation` if any. */
export function determined(role: RoleShape, target: Instance, relation?: SourceRelation): boolean {
  const own = idColumns(role);
  const theirs = idColumns(target);
  if (own === undefined || theirs === undefined) return false;
  const seen = theirs.map((column) => {
    if (relation === undefined) return column;
    const at = relation.to.columnIds.indexOf(column);
    return at < 0 ? undefined : relation.from.columnIds[at];
  });
  return seen.every((c) => c !== undefined && own.includes(c));
}

/**
 * How a reference from `role` to `target` resolves: in the same table, or through the only usable
 * relation; and only when each resource of the role has one target (F3).
 */
export function resolution(project: ProjectFile, role: RoleShape, target: Instance): Resolution {
  if (idColumns(role) === undefined || idColumns(target) === undefined)
    return { ok: false, issue: "noIdRule" };
  if (role.sourceId === target.sourceId)
    return determined(role, target) ? { ok: true } : { ok: false, issue: "notDetermined" };
  const relations = usableRelations(project, role, target);
  const [only, ...others] = relations;
  if (only === undefined) return { ok: false, issue: "noRelation" };
  if (others.length > 0) return { ok: false, issue: "severalRelations" };
  return determined(role, target, only)
    ? { ok: true, via: only.id }
    : { ok: false, issue: "notDetermined" };
}

/** Whether a path writes into the top-level element `name`. */
export const writes = (path: string, name: string) =>
  path === name || path.startsWith(`${name}.`) || path.startsWith(`${name}[`);

export interface Skipped {
  readonly slot: Slot;
  /** `noElement`: the resource has no such reference; `written`: a row already writes it. */
  readonly issue: ResolutionIssue | "noElement" | "written";
}

export interface AutoReferences {
  readonly changes: StoreChange[];
  readonly skipped: Skipped[];
}

type Context = NonNullable<Instance["context"]>;
const contextOf = (role: Instance | undefined, key: keyof Context) => role?.context?.[key];

/**
 * The automatic references of a role after its context changes (F2): for each context slot that
 * changed, the automatic rows pointing to the old target go, and a row to the new target is made
 * on the element the slot fills, marked `auto`. A slot that did not change is left alone, and
 * rows written by hand are never touched. A row that only changes target keeps its id and code.
 */
export function autoReferences(
  project: ProjectFile,
  before: Instance | undefined,
  after: Instance,
  elements: ContextElements,
  newId: () => string,
  versions: ReadonlyMap<string, string>,
): AutoReferences {
  const changes: StoreChange[] = [];
  const skipped: Skipped[] = [];
  const mappings: MappingRow[] = [...project.mappings];
  const readVersion = (id: string) => {
    const version = versions.get(objectKey("mapping", id));
    return version === undefined ? {} : { readVersion: version };
  };
  for (const { slot, key } of SLOTS) {
    const old = contextOf(before, key);
    const next = contextOf(after, key);
    if (old === next) continue;
    const stale = mappings.filter(
      (m) =>
        m.instanceId === after.id &&
        m.transform.kind === "reference" &&
        m.transform.auto === true &&
        m.transform.targetInstanceId === old,
    );
    const target = project.instances.find((i) => i.id === next);
    const element = elements[slot];
    let wanted: MappingRow["transform"] | undefined;
    if (target !== undefined) {
      const resolved = resolution(project, after, target);
      const written = mappings.some(
        (m) => m.instanceId === after.id && !stale.includes(m) && writes(m.path, element ?? ""),
      );
      if (element === undefined) skipped.push({ slot, issue: "noElement" });
      else if (written) skipped.push({ slot, issue: "written" });
      else if (!resolved.ok) skipped.push({ slot, issue: resolved.issue });
      else
        wanted = {
          kind: "reference",
          targetInstanceId: target.id,
          auto: true,
          ...(resolved.via === undefined ? {} : { via: resolved.via }),
        };
    }
    const reused = wanted === undefined ? undefined : stale.find((m) => m.path === element);
    for (const row of stale) {
      if (row === reused) continue;
      changes.push({ op: "delete", kind: "mapping", id: row.id, ...readVersion(row.id) });
      mappings.splice(mappings.indexOf(row), 1);
    }
    if (wanted === undefined || element === undefined) continue;
    if (reused !== undefined) {
      const value: MappingRow = { ...reused, transform: wanted };
      changes.push({
        op: "update",
        kind: "mapping",
        id: reused.id,
        value,
        ...readVersion(reused.id),
      });
      mappings[mappings.indexOf(reused)] = value;
      continue;
    }
    const value: MappingRow = {
      id: newId(),
      code: nextRowCode({ ...project, mappings }),
      instanceId: after.id,
      path: element,
      transform: wanted,
    };
    changes.push({ op: "create", kind: "mapping", value });
    mappings.push(value);
  }
  return { changes, skipped };
}

export interface ReferenceDraft {
  readonly roleId: string;
  readonly path: string;
  readonly targetId: string;
  /** The relation, or "" (same table, or not chosen yet). */
  readonly via: string;
}

export type ReferenceError =
  | "roleRequired"
  | "pathRequired"
  | "targetRequired"
  | "targetSelf"
  | "targetType"
  | "noIdRule"
  | "viaRequired"
  | "viaMismatch"
  | "notReachable";

export interface ReferenceCheck {
  /** What blocks saving: integrity rule 5 and the element's target types, when known. */
  readonly errors: readonly ReferenceError[];
  /** F3: the role's resources can point to different targets; saving is allowed. */
  readonly notDetermined: boolean;
}

/** The relations from the role's table to the target's, whether or not they reach its id. */
export function linkingRelations(
  project: ProjectFile,
  role: Pick<Instance, "sourceId">,
  target: Pick<Instance, "sourceId">,
): SourceRelation[] {
  return (project.sourceRelations ?? []).filter(
    (r) => r.from.sourceId === role.sourceId && r.to.sourceId === target.sourceId,
  );
}

/**
 * The checks of a reference row written by hand (F1). `targets` are the resource types the
 * element allows, when the definitions know it.
 */
export function referenceCheck(
  project: ProjectFile,
  draft: ReferenceDraft,
  targets: ReferenceTargets | undefined,
): ReferenceCheck {
  const errors: ReferenceError[] = [];
  const role = project.instances.find((i) => i.id === draft.roleId);
  const target = project.instances.find((i) => i.id === draft.targetId);
  if (role === undefined) errors.push("roleRequired");
  if (draft.path.trim() === "") errors.push("pathRequired");
  if (target === undefined) errors.push("targetRequired");
  if (role === undefined || target === undefined) return { errors, notDetermined: false };
  if (role.id === target.id) errors.push("targetSelf");
  if (targets !== undefined && !allows(targets, target.resourceType)) errors.push("targetType");
  if (idColumns(role) === undefined || idColumns(target) === undefined) errors.push("noIdRule");
  let relation: SourceRelation | undefined;
  if (role.sourceId !== target.sourceId) {
    relation = linkingRelations(project, role, target).find((r) => r.id === draft.via);
    if (draft.via === "") errors.push("viaRequired");
    else if (relation === undefined) errors.push("viaMismatch");
    else if (!usableRelations(project, role, target).includes(relation))
      errors.push("notReachable");
  }
  const notDetermined =
    !errors.includes("noIdRule") &&
    (role.sourceId === target.sourceId || relation !== undefined) &&
    !determined(role, target, relation);
  return { errors, notDetermined };
}

/** The reference row of a draft; call only when `referenceCheck` finds no error. */
export function referenceRow(row: MappingRow, draft: ReferenceDraft): MappingRow {
  const value: MappingRow = {
    ...row,
    instanceId: draft.roleId,
    path: draft.path.trim(),
    transform: {
      kind: "reference",
      targetInstanceId: draft.targetId,
      ...(draft.via === "" ? {} : { via: draft.via }),
    },
  };
  delete value.columnId;
  return value;
}
