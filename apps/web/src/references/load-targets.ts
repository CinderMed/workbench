/**
 * What the FHIR definitions say about a role's references, loaded on demand in the browser: the
 * elements its context fills (F2) and the resource types a Reference element allows (F1).
 */
import {
  type ReferenceTargets,
  elementTree,
  referenceTargets,
  withDefinitions,
} from "@cindermed/fhir-defs";
import type { Instance } from "@cindermed/model";
import { roleDefinition } from "../picker/tree";
import type { BrowserDefinitions } from "../validation/index-fetch";
import { type ContextElements, SLOTS, contextElements } from "./reference-logic";

type Found = Extract<BrowserDefinitions, { defs: unknown }>;
type Role = Pick<Instance, "resourceType" | "profile">;

/** The elements a role's context fills; `undefined` when its type is not in the definitions. */
export async function loadContextElements(
  found: Found,
  role: Role,
): Promise<ContextElements | undefined> {
  const { defs, fetch } = found;
  const ref = roleDefinition(defs, role);
  if (ref === undefined) return undefined;
  const tree = await withDefinitions(defs, fetch, () => elementTree(defs, ref));
  if (!tree.ok) return undefined;
  const targets = new Map<string, ReferenceTargets>();
  const names: ReadonlySet<string> = new Set(SLOTS.flatMap((s) => s.elements));
  for (const node of tree.value.filter((n) => names.has(n.name))) {
    const answer = await withDefinitions(defs, fetch, () => referenceTargets(defs, ref, node.name));
    if (answer.ok) targets.set(node.name, answer.value);
  }
  return contextElements(tree.value, (name) => targets.get(name));
}

/**
 * The resource types a role's element may point to; `undefined` when the definitions cannot say
 * (unknown type or path, or not a Reference): then every role is offered and validation checks it.
 */
export async function loadTargets(
  found: Found,
  role: Role,
  path: string,
): Promise<ReferenceTargets | undefined> {
  const { defs, fetch } = found;
  const ref = roleDefinition(defs, role);
  if (ref === undefined || path === "") return undefined;
  const answer = await withDefinitions(defs, fetch, () => referenceTargets(defs, ref, path));
  return answer.ok ? answer.value : undefined;
}
