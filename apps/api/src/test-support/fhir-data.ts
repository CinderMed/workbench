/**
 * Tests only: a FHIR data folder with a small stand-in for the R4 core package in its cache, or
 * the real cache read only, and package tarballs to upload (ADR-0030). Nothing is downloaded.
 */
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { c as create } from "tar";

const FHIR = "http://hl7.org/fhir/StructureDefinition/";

export function structureDefinition(
  name: string,
  kind: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    resourceType: "StructureDefinition",
    id: name,
    url: `${FHIR}${name}`,
    name,
    type: name,
    kind,
    abstract: false,
    derivation: "specialization",
    snapshot: { element: [{ id: name, path: name, min: 0, max: "*" }] },
    ...extra,
  };
}

/** The files of a package folder. */
export function packageFiles(
  id: string,
  version: string,
  resources: Record<string, unknown>,
  options: { fhirVersions?: string[]; dependencies?: Record<string, string> } = {},
): Record<string, string> {
  const files: Record<string, string> = {
    "package.json": JSON.stringify({
      name: id,
      version,
      fhirVersions: options.fhirVersions ?? ["4.0.1"],
      ...(options.dependencies === undefined ? {} : { dependencies: options.dependencies }),
    }),
  };
  for (const [file, resource] of Object.entries(resources)) files[file] = JSON.stringify(resource);
  return files;
}

async function writeFiles(dir: string, files: Record<string, string>): Promise<void> {
  await mkdir(dir, { recursive: true });
  for (const [file, text] of Object.entries(files)) await writeFile(join(dir, file), text);
}

/** A data folder whose package cache holds a small `hl7.fhir.r4.core#4.0.1`. */
export async function fhirDataDir(): Promise<{ dir: string; remove: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), "cindermed-api-fhir-"));
  await writeFiles(
    join(dir, "packages", "hl7.fhir.r4.core#4.0.1", "package"),
    packageFiles("hl7.fhir.r4.core", "4.0.1", {
      "StructureDefinition-Patient.json": structureDefinition("Patient", "resource"),
      "StructureDefinition-string.json": structureDefinition("string", "primitive-type"),
    }),
  );
  return { dir, remove: () => rm(dir, { recursive: true, force: true }) };
}

/** A gzipped package tarball (`package/…`). */
export async function packageTarball(files: Record<string, string>): Promise<Uint8Array> {
  const work = await mkdtemp(join(tmpdir(), "cindermed-api-tgz-"));
  try {
    await writeFiles(join(work, "source", "package"), files);
    const file = join(work, "package.tgz");
    await create({ gzip: true, cwd: join(work, "source"), file, portable: true }, ["package"]);
    return new Uint8Array(await readFile(file));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** An IG package for FHIR R4 with one profile-like resource type. */
export const igFiles = (version = "1.0.0", extra: Record<string, unknown> = {}) =>
  packageFiles(
    "example.ig",
    version,
    { "StructureDefinition-MyThing.json": structureDefinition("MyThing", "resource"), ...extra },
    { dependencies: { "hl7.fhir.r4.core": "4.0.1" } },
  );

/** Whether the tests that need the real R4 and R5 core packages run (`FHIR_CORE_PACKAGES=1`). */
export const corePackages = process.env["FHIR_CORE_PACKAGES"] === "1";

/**
 * A data folder whose package cache is the user's FHIR package cache (`~/.fhir/packages`), linked
 * and never written: open it with `offline: true`. Indexes are built in the temporary folder.
 */
export async function coreDataDir(): Promise<{ dir: string; remove: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), "cindermed-api-core-"));
  await symlink(join(homedir(), ".fhir", "packages"), join(dir, "packages"), "dir");
  return { dir, remove: () => rm(dir, { recursive: true, force: true }) };
}
