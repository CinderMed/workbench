/**
 * Tests only: the API's project routes in memory, with its rules for versions (ADR-0028): a batch
 * applies all or nothing, an update or delete on a stale version is a 409 `conflict` with the
 * current version and value, and a schema-invalid result is a 422. `edit` changes an object as
 * another user would.
 */
import { type ProjectFile, type StoredKind, applyChanges, objectKey } from "@cindermed/model";
import { vi } from "vitest";
import { type ApiClient, ApiError, type BatchChange } from "../api/client";
import { objectOf } from "../storage/resolving-store";
import { objectKeys } from "../storage/project-store";

export function fakeServer(start: ProjectFile) {
  let project = JSON.parse(JSON.stringify(start)) as ProjectFile;
  const versions = new Map(objectKeys(project).map((k) => [k, "1"]));
  const bump = (key: string) => {
    versions.set(key, String(Number(versions.get(key) ?? "0") + 1));
  };

  const batch = (changes: readonly BatchChange[]) => {
    const conflicts = changes
      .filter((c) => c.op !== "create")
      .filter((c) => versions.get(`${c.kind}/${c.id}`) !== c.readVersion)
      .map((c) => {
        const version = versions.get(`${c.kind}/${c.id}`) ?? null;
        return {
          kind: c.kind,
          id: c.id,
          version,
          value: version === null ? null : objectOf(project, c.kind as StoredKind, c.id),
        };
      });
    if (conflicts.length > 0)
      throw new ApiError({
        code: "conflict",
        status: 409,
        title: "Changed since it was read",
        detail: "Someone else changed it.",
        conflicts,
      });
    const applied = applyChanges(
      project,
      changes.map((c) =>
        c.op === "create"
          ? c
          : { op: c.op, kind: c.kind, id: c.id, ...("value" in c ? { value: c.value } : {}) },
      ) as never,
    );
    if (!applied.ok)
      throw new ApiError({
        code: applied.reason === "invalid" ? "invalid-project" : "change-refused",
        status: 422,
        title: "Refused",
        ...(applied.reason === "invalid" ? { results: applied.results } : {}),
      });
    project = applied.project;
    for (const t of applied.touched) {
      const key = objectKey(t.kind, t.id);
      if (t.op === "delete") versions.delete(key);
      else if (t.op === "create") versions.set(key, "1");
      else bump(key);
    }
  };

  const api: ApiClient = {
    me: vi.fn(),
    projects: vi.fn(),
    importProject: vi.fn(),
    exportProject: vi.fn(),
    members: vi.fn(),
    invite: vi.fn(),
    setRole: vi.fn(),
    removeMember: vi.fn(),
    withdrawInvitation: vi.fn(),
    loadProject: vi.fn(() =>
      Promise.resolve({
        project: JSON.parse(JSON.stringify(project)) as ProjectFile,
        versions: Object.fromEntries(versions),
      }),
    ),
    comments: vi.fn(() => Promise.resolve([])),
    addComment: vi.fn(),
    resolveComment: vi.fn(),
    deleteComment: vi.fn(),
    settings: vi.fn(),
    updateSettings: vi.fn(),
    fhirIndex: vi.fn(),
    fhirIndexFile: vi.fn(),
    fhirPackages: vi.fn(),
    uploadFhirPackage: vi.fn(),
    removeFhirPackage: vi.fn(),
    terminology: vi.fn(() => Promise.resolve({ search: false, systems: [] })),
    searchCodes: vi.fn(),
    issues: vi.fn(() =>
      Promise.resolve({ results: [], fhir: { kind: "notRun" as const }, errors: 0, warnings: 0 }),
    ),
    verify: vi.fn(),
    exportFile: vi.fn(),
    batch: vi.fn((_p: string, changes: readonly BatchChange[]) => {
      try {
        batch(changes);
        return Promise.resolve();
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    }),
  };
  return {
    api,
    project: () => project,
    version: (kind: StoredKind, id: string) => versions.get(objectKey(kind, id)),
    /** Another user changes a row. */
    editRow: (id: string, patch: Record<string, unknown>) => {
      project = {
        ...project,
        mappings: project.mappings.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      };
      bump(objectKey("mapping", id));
    },
  };
}
