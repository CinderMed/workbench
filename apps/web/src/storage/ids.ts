/** Ids of new objects, as the project format wants them (`^[A-Za-z0-9_-]{6,64}$`). */
import type { IdKind } from "./project-store";

export const PREFIXES: Record<IdKind, string> = {
  project: "prj",
  source: "src",
  column: "col",
  sourceRelation: "rel",
  instance: "ins",
  mapping: "map",
  valueMap: "vm",
  slice: "slc",
  section: "sec",
};

/** Ten random base-36 characters (Web Crypto), for ids of the project format. */
export function randomSuffix(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}
