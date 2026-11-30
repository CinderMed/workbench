// The development realm (docker/keycloak/cindermed-realm.json): its test users keep fixed ids, so
// Keycloak gives each the same subject at every import. Without them, each new Keycloak container
// gave new subjects, the API saw several users with one email, and an invitation could reach a
// user who would never sign in again (#234).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const realm = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../docker/keycloak/cindermed-realm.json"), "utf8"),
) as { users: { id?: string; username: string; email: string; emailVerified: boolean }[] };

describe("the development realm's test users", () => {
  it("have fixed, distinct ids, so their subjects survive a new Keycloak container", () => {
    const ids = realm.users.map((u) => u.id);
    for (const id of ids)
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("are the five project roles, with verified emails", () => {
    expect(realm.users.map((u) => u.username)).toEqual([
      "owner",
      "mapper",
      "reviewer",
      "engineer",
      "viewer",
    ]);
    expect(realm.users.every((u) => u.emailVerified)).toBe(true);
  });
});
