import { type ProjectFile, isProjectFile } from "@cindermed/model";
import { describe, expect, it, vi } from "vitest";
import motuProject from "../../../../fixtures/fml-examples/motu/project.json";
import { ApiError } from "../api/client";
import { fakeServer } from "../test-support/fake-server";
import { ApiStore } from "./api-store";
import { resolvingStore } from "./resolving-store";

const motu = (): ProjectFile => {
  const copy = JSON.parse(JSON.stringify(motuProject)) as unknown;
  if (!isProjectFile(copy)) throw new Error("not a project");
  return copy;
};
const row = () => {
  const found = motu().mappings[0];
  if (found === undefined) throw new Error("fixture changed");
  return found;
};

describe("ApiStore (#221)", () => {
  it("loads the project with its versions, and saves through one batch", async () => {
    const server = fakeServer(motu());
    const store = new ApiStore(server.api, "prj_motu", () => "abcdefghij");
    const loaded = await store.load();
    expect(loaded.versions.get(`mapping/${row().id}`)).toBe("1");
    expect(store.newId("mapping")).toBe("map_abcdefghij");

    const saved = await store.apply([
      {
        op: "update",
        kind: "mapping",
        id: row().id,
        value: { ...row(), code: "R-901" },
        readVersion: "1",
      },
      { op: "create", kind: "mapping", value: { ...row(), id: "map_new0001", code: "R-902" } },
    ]);
    expect(saved.ok && saved.versions.get(`mapping/${row().id}`)).toBe("2");
    expect(saved.ok && saved.project.mappings.at(-1)?.id).toBe("map_new0001");
  });

  it("returns a conflict with the current project, a schema refusal and other failures", async () => {
    const server = fakeServer(motu());
    const store = new ApiStore(server.api, "prj_motu");
    server.editRow(row().id, { code: "R-950" });
    const stale = await store.apply([
      { op: "update", kind: "mapping", id: row().id, value: row(), readVersion: "1" },
    ]);
    expect(!stale.ok && stale.reason === "conflict" && stale.keys).toEqual([`mapping/${row().id}`]);
    expect(
      !stale.ok && stale.reason === "conflict" && stale.current.versions.get(`mapping/${row().id}`),
    ).toBe("2");

    const invalid = await store.apply([
      {
        op: "update",
        kind: "mapping",
        id: row().id,
        value: { ...row(), code: "nope" },
        readVersion: "2",
      },
    ]);
    expect(!invalid.ok && invalid.reason).toBe("invalid");

    vi.mocked(server.api.batch).mockRejectedValueOnce(
      new ApiError({
        code: "forbidden",
        status: 403,
        title: "Not allowed",
        detail: "The viewer role cannot edit.",
      }),
    );
    const forbidden = await store.apply([
      { op: "delete", kind: "mapping", id: row().id, readVersion: "2" },
    ]);
    expect(forbidden).toEqual({
      ok: false,
      reason: "writeFailed",
      message: "The viewer role cannot edit.",
    });
    await expect(store.apply([{ op: "delete", kind: "mapping", id: row().id }])).rejects.toThrow(
      /no read version/,
    );
  });

  it("asks which version to keep, and keeps a deletion that happened meanwhile", async () => {
    const server = fakeServer(motu());
    const resolve = vi.fn(() => Promise.resolve("mine" as const));
    const store = resolvingStore(new ApiStore(server.api, "prj_motu"), resolve);
    server.editRow(row().id, { code: "R-950" });
    const kept = await store.apply([
      {
        op: "update",
        kind: "mapping",
        id: row().id,
        value: { ...row(), code: "R-960" },
        readVersion: "1",
      },
    ]);
    expect(resolve).toHaveBeenCalledOnce();
    expect(kept.ok).toBe(true);
    expect(server.project().mappings.find((m) => m.id === row().id)?.code).toBe("R-960");

    // Deleted by someone else: "mine" cannot apply, the conflict stands.
    const gone = resolvingStore(new ApiStore(server.api, "prj_motu"), resolve);
    const result = await gone.apply([
      {
        op: "update",
        kind: "mapping",
        id: "map_gone0001",
        value: { ...row(), id: "map_gone0001" },
        readVersion: "1",
      },
    ]);
    expect(!result.ok && result.reason).toBe("conflict");
  });
});
