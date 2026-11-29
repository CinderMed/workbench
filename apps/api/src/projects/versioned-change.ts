import type { Change } from "@cindermed/model";

/**
 * A change with the version of the object it read (A3, #20): an update or a delete applies only
 * when the object still has that version. Its own module, so the repository and the review rules
 * share it without importing each other.
 */
export type VersionedChange = Change & { readonly readVersion?: string };
