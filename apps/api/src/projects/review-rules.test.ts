import { describe, expect, it } from "vitest";
import type { MemberRole } from "../db/schema.js";
import { reviewDecision } from "./review-rules.js";
import type { VersionedChange } from "./versioned-change.js";

const row = (status?: string, notes = "a") => ({
  id: "map_000001",
  code: "R-001",
  columnId: "col_000001",
  instanceId: "ins_000001",
  path: "status",
  transform: { kind: "copy" },
  notes,
  ...(status === undefined ? {} : { review: { status, comments: [] } }),
});
const update = (value: unknown): VersionedChange =>
  ({ op: "update", kind: "mapping", id: "map_000001", value, readVersion: "1" }) as VersionedChange;
const decide = (role: MemberRole, current: unknown, next: unknown) =>
  reviewDecision(role, update(next), current);
const ROLES: MemberRole[] = ["owner", "mapper", "reviewer", "engineer", "viewer"];

describe("row status rules (A5, #42)", () => {
  it("lets only owners and reviewers approve, or change an approved status", () => {
    expect(ROLES.filter((r) => decide(r, row("toReview"), row("approved")).ok)).toEqual([
      "owner",
      "reviewer",
    ]);
    expect(ROLES.filter((r) => decide(r, row("approved"), row("draft")).ok)).toEqual([
      "owner",
      "reviewer",
    ]);
    const refused = decide("mapper", row("toReview"), row("approved"));
    expect(refused).toMatchObject({
      ok: false,
      needs: ["approve"],
      kind: "mapping",
      id: "map_000001",
    });
    const created = reviewDecision(
      "mapper",
      { op: "create", kind: "mapping", value: row("approved") } as VersionedChange,
      undefined,
    );
    expect(created.ok).toBe(false);
  });

  it("lets editors and reviewers change other statuses, but not viewers", () => {
    expect(ROLES.filter((r) => decide(r, row("draft"), row("toReview")).ok)).toEqual([
      "owner",
      "mapper",
      "reviewer",
      "engineer",
    ]);
  });

  it("needs edit for content, and resets an approved object to To review", () => {
    expect(ROLES.filter((r) => decide(r, row("draft", "a"), row("draft", "b")).ok)).toEqual([
      "owner",
      "mapper",
      "engineer",
    ]);
    const edited = decide("mapper", row("approved", "a"), row("approved", "b"));
    expect(
      edited.ok &&
        (edited.change as { value: { review: { status: string; comments: unknown[] } } }).value
          .review,
    ).toEqual({
      status: "toReview",
      comments: [],
    });
    // An owner too: the edited content is what a reviewer has to see.
    const byOwner = decide("owner", row("approved", "a"), row("approved", "b"));
    expect(
      byOwner.ok &&
        (byOwner.change as { value: { review: { status: string } } }).value.review.status,
    ).toBe("toReview");
    // Unchanged content keeps the status, whatever the key order.
    const same = decide("mapper", row("approved"), { ...row("approved") });
    expect(
      same.ok && (same.change as { value: { review: { status: string } } }).value.review.status,
    ).toBe("approved");
  });

  it("leaves deletions and objects without a review to the edit permission", () => {
    const del = {
      op: "delete",
      kind: "mapping",
      id: "map_000001",
      readVersion: "1",
    } as VersionedChange;
    expect(ROLES.filter((r) => reviewDecision(r, del, row("approved")).ok)).toEqual([
      "owner",
      "mapper",
      "engineer",
    ]);
    const source = {
      op: "update",
      kind: "source",
      id: "src_000001",
      value: { id: "src_000001", name: "t" },
      readVersion: "1",
    } as VersionedChange;
    expect(
      ROLES.filter((r) => reviewDecision(r, source, { id: "src_000001", name: "s" }).ok),
    ).toEqual(["owner", "mapper", "engineer"]);
  });
});
