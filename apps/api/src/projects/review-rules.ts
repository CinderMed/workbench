/**
 * Row statuses (A5, #42): who may change an object's review status, decided on 2026-11-29.
 * - Setting Approved, or changing a status away from Approved, needs `approve` (owner, reviewer).
 * - A change that only changes the status, to another status, needs `edit` or `approve`, so a
 *   reviewer can send a row back without the right to edit it.
 * - Any other change needs `edit`. When it changes the content of an approved object, the API sets
 *   the object's status back to `toReview`: nothing stays Approved that a reviewer has not seen.
 * The objects with a review are columns, roles, rows and value maps.
 */
import type { StoredKind } from "@cindermed/model";
import type { MemberRole } from "../db/schema.js";
import { type Action, can } from "../permissions.js";
import type { VersionedChange } from "./versioned-change.js";

const REVIEWED: ReadonlySet<StoredKind> = new Set(["column", "instance", "mapping", "valueMap"]);

type Value = Record<string, unknown> & { review?: { status?: string } & Record<string, unknown> };

const statusOf = (value: unknown): string | undefined =>
  (value as Value | undefined)?.review?.status;

/**
 * The value without its review status and comments: comments are changed through their own
 * routes (A6), so a stale copy of them in a change is not a content change.
 */
function withoutStatus(value: unknown): unknown {
  const copy = { ...(value as Value) };
  if (copy.review !== undefined) {
    const review = { ...copy.review };
    delete review.status;
    delete review["comments"];
    copy.review = review;
  }
  return copy;
}

/** Same JSON content, whatever the order of keys. */
function same(a: unknown, b: unknown): boolean {
  const canonical = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canonical)
      : v !== null && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v as Record<string, unknown>)
              .filter(([, x]) => x !== undefined)
              .sort(([x], [y]) => (x < y ? -1 : 1))
              .map(([k, x]) => [k, canonical(x)]),
          )
        : v;
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

export type ReviewDecision =
  | { readonly ok: true; readonly change: VersionedChange }
  | {
      readonly ok: false;
      readonly needs: readonly Action[];
      readonly kind: StoredKind;
      readonly id: string;
    };

/**
 * What a change needs of the caller's role, and the change as the API stores it (with the status
 * reset to `toReview` when the content of an approved object changes). `current` is the object
 * before the change; undefined for a creation.
 */
export function reviewDecision(
  role: MemberRole,
  change: VersionedChange,
  current: unknown,
): ReviewDecision {
  const id = change.op === "create" ? change.value.id : change.id;
  const refuse = (needs: readonly Action[]): ReviewDecision => ({
    ok: false,
    needs,
    kind: change.kind,
    id,
  });
  const allowed = (needs: readonly Action[]) => needs.some((a) => can(role, a));

  if (change.kind === "project") return { ok: true, change }; // `manage`, checked by the route.
  if (change.op === "delete" || !REVIEWED.has(change.kind))
    return allowed(["edit"]) ? { ok: true, change } : refuse(["edit"]);

  const before = change.op === "create" ? undefined : statusOf(current);
  const after = statusOf(change.value);
  const touchesApproved = before !== after && (before === "approved" || after === "approved");
  if (touchesApproved && !allowed(["approve"])) return refuse(["approve"]);

  if (change.op === "update" && same(withoutStatus(current), withoutStatus(change.value))) {
    // Only the status changes (or nothing does).
    return touchesApproved || allowed(["edit", "approve"])
      ? { ok: true, change }
      : refuse(["edit", "approve"]);
  }

  if (!allowed(["edit"])) return refuse(["edit"]);
  if (change.op === "update" && before === "approved" && after === "approved") {
    const value = change.value as Value;
    return {
      ok: true,
      change: {
        ...change,
        value: { ...value, review: { ...value.review, status: "toReview" } },
      } as VersionedChange,
    };
  }
  return { ok: true, change };
}
