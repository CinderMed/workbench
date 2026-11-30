/**
 * The FHIR definitions of the projects (ADR-0030): the API builds the compact definition index
 * (ADR-0013) of each project's FHIR version and packages with the shared loader, keeps it on the
 * `fhir-packages` volume, and reads its files back for the browser. Packages a project uploads as a
 * `.tgz` live in a folder of that project only, found before the shared FHIR package cache.
 *
 * Layout of the data folder:
 * - `packages/`: the FHIR package cache (`<id>#<version>/package/`), shared by every project.
 * - `cindermed/uploads/<project key>/`: a project's uploaded packages, laid out like the cache.
 * - `cindermed/indexes/<indexId>/`: built indexes, as served (`index.json` and the documents).
 * - `cindermed/index-keys/<key>.json`: which index a FHIR version, package list and set of
 *   uploads gives, so a project's index is built once.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type IndexManifest, indexId as indexIdOf } from "@cindermed/fhir-defs";
import {
  type InstalledPackage,
  type LoadedDefinitions,
  type PackageOptions,
  installPackage,
  loadDefinitions,
  writeIndex,
} from "@cindermed/fhir-packages";

export interface FhirStoreOptions {
  /** The data folder (the `fhir-packages` volume). */
  readonly dataDir: string;
  /** The package registry. Default: packages.fhir.org. */
  readonly registry?: string;
  /** Never download: packages must be in the cache or uploaded. */
  readonly offline?: boolean;
  /** The fetch function for the registry (tests pass their own). */
  readonly fetch?: typeof globalThis.fetch;
  /** Largest uploaded tarball, in bytes. */
  readonly maxUploadBytes?: number;
}

/** A package as a project lists it. */
export interface ProjectPackage {
  readonly name: string;
  readonly version: string;
}

/** The index of a project's FHIR version and packages. */
export interface ProjectIndex {
  /** The SHA-256 of `index.json` (ADR-0013): the index's files never change under this id. */
  readonly indexId: string;
  readonly fhirVersion: string;
  /** Every package the index was built from, dependencies included. */
  readonly packages: IndexManifest["packages"];
  /** Definitions left out of the index, with why. */
  readonly issues: readonly { readonly code: string; readonly message: string }[];
}

/** An uploaded package of a project. */
export interface UploadedPackage {
  readonly id: string;
  readonly version: string;
  readonly tarballSha256: string;
}

const SHA256 = /^[0-9a-f]{64}$/;
/** One segment of an index file path: no separators, no spaces (linear, no backtracking). */
const SEGMENT = /^[A-Za-z0-9._-]+$/;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** Whether a path is one an index can hold: `index.json`, `types/Patient.json` and the like. */
export function isIndexFile(file: string): boolean {
  if (file.length > 512 || !file.endsWith(".json")) return false;
  return file
    .split("/")
    .every((segment) => segment !== "." && segment !== ".." && SEGMENT.test(segment));
}

export interface FhirStore {
  /** The project's index, built on first use. Throws `PackageError` when it cannot be built. */
  indexFor(
    projectId: string,
    fhirVersion: string,
    packages: readonly ProjectPackage[],
  ): Promise<ProjectIndex>;
  /** A file of a built index, or undefined when there is no such index or file. */
  readIndexFile(indexId: string, file: string): Promise<string | undefined>;
  /** Installs an uploaded tarball for a project. Throws `PackageError` when it is refused. */
  upload(projectId: string, fhirVersion: string, tarball: Uint8Array): Promise<InstalledPackage>;
  /** The packages a project uploaded, by id and version. */
  uploaded(projectId: string): Promise<readonly UploadedPackage[]>;
  /** Removes an uploaded package; false when the project has no such upload. */
  removeUpload(projectId: string, id: string, version: string): Promise<boolean>;
}

export function fhirStore(options: FhirStoreOptions): FhirStore {
  const cacheDir = join(options.dataDir, "packages");
  const root = join(options.dataDir, "cindermed");
  const indexesDir = join(root, "indexes");
  const keysDir = join(root, "index-keys");
  // Project ids come from imported files: the folder is named by a digest, never by the id.
  const uploadsDir = (projectId: string) => join(root, "uploads", sha256(projectId).slice(0, 32));
  const building = new Map<string, Promise<ProjectIndex>>();

  async function uploaded(projectId: string): Promise<UploadedPackage[]> {
    const dir = uploadsDir(projectId);
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return [];
    }
    const found: UploadedPackage[] = [];
    for (const name of names.sort()) {
      const at = name.lastIndexOf("#");
      if (name.startsWith(".") || at < 1) continue;
      try {
        const kept = (
          JSON.parse(await readFile(join(dir, name, "cindermed.json"), "utf8")) as {
            tarballSha256?: unknown;
          }
        ).tarballSha256;
        if (typeof kept === "string" && SHA256.test(kept))
          found.push({ id: name.slice(0, at), version: name.slice(at + 1), tarballSha256: kept });
      } catch {
        // Not a complete upload: ignored.
      }
    }
    return found;
  }

  async function build(
    projectId: string,
    fhirVersion: string,
    packages: readonly ProjectPackage[],
    keyFile: string,
  ): Promise<ProjectIndex> {
    const packageOptions: PackageOptions = {
      cacheDir,
      localDirs: [uploadsDir(projectId)],
      ...(options.offline === true ? { offline: true } : {}),
      ...(options.registry === undefined ? {} : { registry: options.registry }),
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    };
    const loaded: LoadedDefinitions = await loadDefinitions(
      fhirVersion,
      packages.map((p) => ({ id: p.name, version: p.version })),
      packageOptions,
    );
    const id = indexIdOf(loaded.index.manifestText);
    const folder = join(indexesDir, id);
    if (!(await exists(join(folder, "index.json")))) {
      // Written aside, then renamed into place: a reader never sees half an index.
      const temporary = join(indexesDir, `.building-${randomUUID()}`);
      try {
        await writeIndex(loaded.index, temporary);
        if (!(await exists(folder))) await rename(temporary, folder);
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    }
    const index: ProjectIndex = {
      indexId: id,
      fhirVersion,
      packages: loaded.index.manifest.packages,
      issues: loaded.issues.map((i) => ({ code: i.code, message: i.message })),
    };
    await mkdir(keysDir, { recursive: true });
    const temporary = `${keyFile}.${randomUUID()}`;
    await writeFile(temporary, JSON.stringify(index));
    await rename(temporary, keyFile);
    return index;
  }

  return {
    async indexFor(projectId, fhirVersion, packages) {
      // The same version, packages and uploaded tarballs always give the same index.
      const key = sha256(
        JSON.stringify({
          fhirVersion,
          packages: packages.map((p) => `${p.name}#${p.version}`).sort(),
          uploads: (await uploaded(projectId)).map(
            (u) => `${u.id}#${u.version}=${u.tarballSha256}`,
          ),
        }),
      );
      const keyFile = join(keysDir, `${key}.json`);
      try {
        const kept = JSON.parse(await readFile(keyFile, "utf8")) as ProjectIndex;
        if (
          SHA256.test(kept.indexId) &&
          (await exists(join(indexesDir, kept.indexId, "index.json")))
        )
          return kept;
      } catch {
        // Not built yet.
      }
      let running = building.get(key);
      if (running === undefined) {
        running = build(projectId, fhirVersion, packages, keyFile).finally(() => {
          building.delete(key);
        });
        building.set(key, running);
      }
      return running;
    },

    async readIndexFile(indexId, file) {
      if (!SHA256.test(indexId) || !isIndexFile(file)) return undefined;
      try {
        return await readFile(join(indexesDir, indexId, file), "utf8");
      } catch {
        return undefined;
      }
    },

    upload(projectId, fhirVersion, tarball) {
      return installPackage(tarball, uploadsDir(projectId), {
        fhirVersion,
        ...(options.maxUploadBytes === undefined
          ? {}
          : { limits: { maxDownloadBytes: options.maxUploadBytes } }),
      });
    },

    uploaded,

    async removeUpload(projectId, id, version) {
      if (!(await uploaded(projectId)).some((u) => u.id === id && u.version === version))
        return false;
      await rm(join(uploadsDir(projectId), `${id}#${version}`), { recursive: true, force: true });
      return true;
    },
  };
}
