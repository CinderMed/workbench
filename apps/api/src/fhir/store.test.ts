import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { FhirDefinitions } from "@cindermed/fhir-defs";
import { PackageConflictError, PackageError } from "@cindermed/fhir-packages";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  fhirDataDir,
  igFiles,
  packageTarball,
  structureDefinition,
} from "../test-support/fhir-data.js";
import { type FhirStore, fhirStore, isIndexFile } from "./store.js";

let data: { dir: string; remove: () => Promise<void> };
let store: FhirStore;
const asked: string[] = [];
/** No registry: every request is refused, so nothing is downloaded. */
const noRegistry: typeof globalThis.fetch = (input) => {
  asked.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  return Promise.resolve(new Response("", { status: 404 }));
};

beforeEach(async () => {
  data = await fhirDataDir();
  asked.length = 0;
  store = fhirStore({ dataDir: data.dir, fetch: noRegistry });
});
afterEach(async () => {
  await data.remove();
});

describe("the projects' FHIR definition indexes (ADR-0030)", () => {
  it("builds a project's index once, keeps it on disk and reads its files back", async () => {
    const index = await store.indexFor("prj_a", "4.0.1", []);
    expect(index.indexId).toMatch(/^[0-9a-f]{64}$/);
    expect(index).toMatchObject({
      fhirVersion: "4.0.1",
      packages: [{ id: "hl7.fhir.r4.core", version: "4.0.1" }],
      issues: [],
    });
    const manifest = await store.readIndexFile(index.indexId, "index.json");
    expect(manifest).toBeDefined();
    const opened = FhirDefinitions.open(JSON.parse(manifest ?? ""));
    if (!opened.ok) throw new Error("not an index");
    expect(opened.value.resourceTypes()).toEqual(["Patient"]);
    expect(await store.readIndexFile(index.indexId, "types/Patient.json")).toContain('"Patient"');

    // A second store on the same folder (an API restart) reads the kept index, building nothing.
    const again = fhirStore({ dataDir: data.dir, fetch: noRegistry, offline: true });
    expect(await again.indexFor("prj_b", "4.0.1", [])).toEqual(index);
    expect(await readdir(join(data.dir, "cindermed", "indexes"))).toEqual([index.indexId]);
  });

  it("builds one index for concurrent requests", async () => {
    const [a, b] = await Promise.all([
      store.indexFor("prj_a", "4.0.1", []),
      store.indexFor("prj_a", "4.0.1", []),
    ]);
    expect(a).toEqual(b);
  });

  it("reads only well-formed file paths of an index", async () => {
    const { indexId } = await store.indexFor("prj_a", "4.0.1", []);
    for (const file of [
      "../index.json",
      "types/../../x.json",
      "/etc/passwd",
      "types/a b.json",
      "x.txt",
    ])
      expect(await store.readIndexFile(indexId, file)).toBeUndefined();
    expect(await store.readIndexFile("not-an-id", "index.json")).toBeUndefined();
    expect(await store.readIndexFile("0".repeat(64), "index.json")).toBeUndefined();
    expect(isIndexFile("profiles/example.ig/MyThing.json")).toBe(true);
    expect(isIndexFile(`${"a".repeat(600)}.json`)).toBe(false);
  });

  it("says why an index cannot be built", async () => {
    await expect(
      store.indexFor("prj_a", "4.0.1", [{ name: "missing.ig", version: "1.0.0" }]),
    ).rejects.toThrow(PackageError);
    expect(asked).toEqual(["https://packages.fhir.org/missing.ig"]);
    await expect(store.indexFor("prj_a", "9.9.9", [])).rejects.toThrow(
      "FHIR version 9.9.9 is not supported",
    );
  });
});

describe("uploaded packages (A1, ADR-0030)", () => {
  it("are used by the project that uploaded them only", async () => {
    const tgz = await packageTarball(igFiles());
    const installed = await store.upload("prj_a", "4.0.1", tgz);
    expect(installed).toMatchObject({ id: "example.ig", version: "1.0.0", created: true });
    expect(await store.uploaded("prj_a")).toEqual([
      { id: "example.ig", version: "1.0.0", tarballSha256: installed.tarballSha256 },
    ]);
    expect(await store.uploaded("prj_b")).toEqual([]);

    const ig = [{ name: "example.ig", version: "1.0.0" }];
    const index = await store.indexFor("prj_a", "4.0.1", ig);
    expect(index.packages).toContainEqual({
      id: "example.ig",
      version: "1.0.0",
      tarballSha256: installed.tarballSha256,
    });
    expect(asked).toEqual([]);
    // Another project does not see it: the registry is asked, and has no such package.
    await expect(store.indexFor("prj_b", "4.0.1", ig)).rejects.toThrow(PackageError);
  });

  it("change the project's index when one is replaced", async () => {
    const ig = [{ name: "example.ig", version: "1.0.0" }];
    await store.upload("prj_a", "4.0.1", await packageTarball(igFiles()));
    const first = await store.indexFor("prj_a", "4.0.1", ig);
    const other = await packageTarball(
      igFiles("1.0.0", {
        "StructureDefinition-Other.json": structureDefinition("Other", "resource"),
      }),
    );
    await expect(store.upload("prj_a", "4.0.1", other)).rejects.toThrow(PackageConflictError);
    expect(await store.removeUpload("prj_a", "example.ig", "1.0.0")).toBe(true);
    expect(await store.removeUpload("prj_a", "example.ig", "1.0.0")).toBe(false);
    expect(await store.removeUpload("prj_a", "../..", "x")).toBe(false);
    await store.upload("prj_a", "4.0.1", other);
    const second = await store.indexFor("prj_a", "4.0.1", ig);
    expect(second.indexId).not.toBe(first.indexId);
  });

  it("are refused for another FHIR version, and above the size limit", async () => {
    await expect(store.upload("prj_a", "5.0.0", await packageTarball(igFiles()))).rejects.toThrow(
      "example.ig#1.0.0 is for FHIR 4.0.1, not 5.0.0",
    );
    const small = fhirStore({ dataDir: data.dir, maxUploadBytes: 10 });
    await expect(small.upload("prj_a", "4.0.1", await packageTarball(igFiles()))).rejects.toThrow(
      "larger than the upload limit",
    );
    expect(await store.uploaded("prj_a")).toEqual([]);
  });
});
