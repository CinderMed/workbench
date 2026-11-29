/**
 * Conflicts with a choice (A3, #221): when a change meets an object that someone else changed
 * since it was read, the store asks the user which version to keep. "Mine" applies the change
 * again on top of the current version; "theirs" keeps what the server holds (the grid then shows
 * it). The wrapper works over any `ProjectStore`, so the grid itself does not change.
 */
import { type ProjectFile, type StoredKind, objectKey } from "@cindermed/model";
import type { Loaded, ProjectStore, StoreChange, StoreResult } from "./project-store";

export interface Conflict {
  /** The changes that met the conflict. */
  readonly changes: readonly StoreChange[];
  /** The objects that changed, as `kind/id`. */
  readonly keys: readonly string[];
  /** The project as the server holds it now. */
  readonly current: Loaded;
}

export type Choice = "mine" | "theirs";
export type Resolve = (conflict: Conflict) => Promise<Choice>;

/** An object of a project by kind and id (a table without its columns), or undefined. */
export function objectOf(project: ProjectFile, kind: StoredKind, id: string): unknown {
  switch (kind) {
    case "project":
      return project.project.id === id ? project.project : undefined;
    case "source": {
      const source = project.sources.find((s) => s.id === id);
      if (source === undefined) return undefined;
      const copy: Record<string, unknown> = { ...source };
      delete copy["columns"];
      return copy;
    }
    case "column":
      return project.sources.flatMap((s) => s.columns).find((c) => c.id === id);
    case "sourceRelation":
      return (project.sourceRelations ?? []).find((r) => r.id === id);
    case "instance":
      return project.instances.find((i) => i.id === id);
    case "mapping":
      return project.mappings.find((m) => m.id === id);
    case "valueMap":
      return project.valueMaps.find((v) => v.id === id);
  }
}

/** The changes read again at the current versions; undefined when an object they change is gone. */
function rebase(changes: readonly StoreChange[], current: Loaded): StoreChange[] | undefined {
  const rebased: StoreChange[] = [];
  for (const change of changes) {
    if (change.op === "create") {
      rebased.push(change);
      continue;
    }
    const version = current.versions.get(objectKey(change.kind, change.id));
    if (version === undefined) return undefined;
    rebased.push({ ...change, readVersion: version });
  }
  return rebased;
}

export function resolvingStore(
  store: Pick<ProjectStore, "apply" | "newId">,
  resolve: Resolve,
): Pick<ProjectStore, "apply" | "newId"> {
  const apply = async (changes: readonly StoreChange[], attempts = 3): Promise<StoreResult> => {
    const result = await store.apply(changes);
    if (result.ok || result.reason !== "conflict" || attempts === 0) return result;
    const choice = await resolve({ changes, keys: result.keys, current: result.current });
    if (choice === "theirs") return result;
    // An object that was deleted meanwhile cannot take "mine": its deletion stands.
    const rebased = rebase(changes, result.current);
    return rebased === undefined ? result : apply(rebased, attempts - 1);
  };
  return { apply: (changes) => apply(changes), newId: (kind) => store.newId(kind) };
}
