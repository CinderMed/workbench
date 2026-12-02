/**
 * What a role can be (C1, #27): the resource types of the project's FHIR version and the profiles
 * of its packages, read from the compact definition index. Without definitions the type and
 * profile are typed by hand and checked by validation, as before.
 */
import type { FhirDefinitions } from "@cindermed/fhir-defs";

export interface ProfileChoice {
  /** The canonical URL the role keeps (`Instance.profile`). */
  readonly url: string;
  readonly name: string;
  /** The package it comes from, `<id>#<version>`. */
  readonly package: string;
}

/** The concrete resource types, sorted. */
export const resourceTypes = (defs: FhirDefinitions): string[] => defs.resourceTypes();

/** The profiles that constrain a resource type, sorted by name. */
export function profilesFor(defs: FhirDefinitions, resourceType: string): ProfileChoice[] {
  return defs.manifest.entries
    .filter(
      (e) => e.kind === "resource" && e.derivation === "constraint" && e.type === resourceType,
    )
    .map((e) => ({ url: e.url, name: e.name, package: e.package }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.url.localeCompare(b.url));
}

export type RoleTypeIssue = "typeMissing" | "typeUnknown" | "profileOtherType";

/**
 * Whether a resource type and profile can be saved. With definitions, the type must be one of
 * them and a profile listed there must constrain that type; a profile not in the definitions is
 * kept (validation reports it, as for any canonical).
 */
export function roleTypeIssue(
  defs: FhirDefinitions | undefined,
  resourceType: string,
  profile: string,
): RoleTypeIssue | undefined {
  if (resourceType === "") return "typeMissing";
  if (defs === undefined) return undefined;
  if (!defs.resourceTypes().includes(resourceType)) return "typeUnknown";
  const entry = profile === "" ? undefined : defs.entry(profile);
  if (entry !== undefined && entry.type !== resourceType) return "profileOtherType";
  return undefined;
}
