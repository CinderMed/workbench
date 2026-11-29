/**
 * The API implementation of `ProjectStore` (ADR-0021, module 4, #221): the grid's changes go to
 * the API as one batch (all or nothing, A3/D8) with the version each object was read at. After a
 * write the store reloads the project, so the grid always shows what the server holds, and after
 * a conflict it returns the current project and the objects that changed. Ids of new objects are
 * made here, as in the local store; the server keeps them.
 */
import type { ApiClient, BatchChange } from "../api/client";
import { ApiError } from "../api/client";
import { PREFIXES, randomSuffix } from "./ids";
import type { IdKind, Loaded, ProjectStore, StoreChange, StoreResult } from "./project-store";

/** A batch item from a store change: updates and deletes carry the version they read. */
function batchItem(change: StoreChange): BatchChange {
  if (change.op === "create")
    return {
      op: "create",
      kind: change.kind,
      value: change.value,
      ...(change.parentId === undefined ? {} : { parentId: change.parentId }),
    };
  const readVersion = change.readVersion;
  if (readVersion === undefined)
    throw new Error(`the ${change.op} of ${change.kind} ${change.id} has no read version`);
  return change.op === "update"
    ? { op: "update", kind: change.kind, id: change.id, value: change.value, readVersion }
    : { op: "delete", kind: change.kind, id: change.id, readVersion };
}

export class ApiStore implements ProjectStore {
  constructor(
    private readonly api: ApiClient,
    readonly projectId: string,
    private readonly random: () => string = randomSuffix,
  ) {}

  async load(): Promise<Loaded> {
    const { project, versions } = await this.api.loadProject(this.projectId);
    return { project, versions: new Map(Object.entries(versions)) };
  }

  async apply(changes: readonly StoreChange[]): Promise<StoreResult> {
    try {
      await this.api.batch(this.projectId, changes.map(batchItem));
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const { problem } = error;
      switch (problem.code) {
        case "conflict":
          return {
            ok: false,
            reason: "conflict",
            keys: (problem.conflicts ?? []).map((c) => `${c.kind}/${c.id}`),
            current: await this.load(),
          };
        case "invalid-project":
          return { ok: false, reason: "invalid", results: problem.results ?? [] };
        case "already-exists":
          return {
            ok: false,
            reason: "exists",
            kind: firstKind(changes),
            id: firstId(changes),
            message: error.message,
          };
        case "change-refused":
          return {
            ok: false,
            reason: "refused",
            kind: firstKind(changes),
            id: firstId(changes),
            message: error.message,
          };
        case "not-found":
          return {
            ok: false,
            reason: "missing",
            kind: firstKind(changes),
            id: firstId(changes),
            message: error.message,
          };
        default:
          // Not allowed for the caller's role (403), the session ended (401), the API is down.
          return { ok: false, reason: "writeFailed", message: error.message };
      }
    }
    return { ok: true, ...(await this.load()) };
  }

  newId(kind: IdKind): string {
    return `${PREFIXES[kind]}_${this.random()}`;
  }
}

const firstKind = (changes: readonly StoreChange[]) => changes[0]?.kind ?? "project";
const firstId = (changes: readonly StoreChange[]) => {
  const first = changes[0];
  return first === undefined ? "" : first.op === "create" ? first.value.id : first.id;
};
