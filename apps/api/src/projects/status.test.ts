import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { FastifyInstance, InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import type { Db } from "../db/connect.js";
import type { MemberRole } from "../db/schema.js";
import { testAuthenticate, testDb, withDatabase } from "../test-support/test-db.js";

interface Row {
  id: string;
  review?: { status: string };
  [key: string]: unknown;
}
const motu = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, "../../../../fixtures/fml-examples/motu/project.json"),
    "utf8",
  ),
) as { project: Record<string, unknown>; mappings: Row[] };

const must = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error("fixture changed");
  return value;
};

describe.skipIf(!withDatabase)("row statuses through the API (A5, #42)", () => {
  let app: FastifyInstance;
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    ({ db, drop } = await testDb());
    app = await buildApp({ version: "0.0.0", db, authenticate: testAuthenticate });
  });
  afterAll(async () => {
    await app.close();
    await drop();
  });

  const as = (who: string, options: InjectOptions) =>
    app.inject({ ...options, headers: { ...options.headers, "x-test-user": who } });
  let counter = 0;
  /** MOTU owned by ada, bob a mapper, cy a reviewer; the first row in `status`. */
  const project = async (status: string) => {
    counter += 1;
    const id = `prj_stat${String(counter).padStart(4, "0")}`;
    const first = must(motu.mappings[0]);
    const mappings = [{ ...first, review: { status } }, ...motu.mappings.slice(1)];
    await as("ada", {
      method: "POST",
      url: "/api/projects:import",
      payload: { ...motu, mappings, project: { ...motu.project, id } },
    });
    for (const [who, role] of [
      ["bob", "mapper"],
      ["cy", "reviewer"],
    ] as [string, MemberRole][]) {
      await as(who, { method: "GET", url: "/api/me" });
      const user = await db
        .selectFrom("users")
        .select("id")
        .where("sub", "=", `sub-${who}`)
        .executeTakeFirstOrThrow();
      await db
        .insertInto("project_members")
        .values({ project_id: id, user_id: user.id, role })
        .execute();
    }
    return { p: id, row: must(mappings[0]) };
  };
  const put = (who: string, p: string, value: Row, version = "1") =>
    as(who, {
      method: "PUT",
      url: `/api/projects/${p}/entities/mapping/${value.id}`,
      headers: { "if-match": `"${version}"` },
      payload: { value },
    });
  const stored = async (p: string, id: string) =>
    (await as("ada", { method: "GET", url: `/api/projects/${p}/entities/mapping/${id}` })).json<{
      value: Row;
    }>().value;

  it("lets a reviewer approve without the right to edit, and refuses a mapper", async () => {
    const { p, row } = await project("toReview");
    const byMapper = await put("bob", p, { ...row, review: { status: "approved" } });
    expect(byMapper.statusCode).toBe(403);
    expect(byMapper.json()).toMatchObject({ code: "forbidden", needs: ["approve"] });
    expect((await put("cy", p, { ...row, review: { status: "approved" } })).statusCode).toBe(200);
    expect((await stored(p, row.id)).review?.status).toBe("approved");
    // A reviewer cannot change the content.
    expect(
      (await put("cy", p, { ...row, notes: "x", review: { status: "approved" } }, "2")).statusCode,
    ).toBe(403);
  });

  it("sets an approved row back to To review when its content changes", async () => {
    const { p, row } = await project("approved");
    const edited = await put("bob", p, { ...row, notes: "new mapping note" });
    expect(edited.statusCode).toBe(200);
    expect(await stored(p, row.id)).toMatchObject({
      notes: "new mapping note",
      review: { status: "toReview" },
    });
  });

  it("refuses a whole batch with one change the role may not make", async () => {
    const { p, row } = await project("toReview");
    const other = must(motu.mappings[1]);
    const response = await as("bob", {
      method: "POST",
      url: `/api/projects/${p}/entities:batch`,
      payload: {
        changes: [
          {
            op: "update",
            kind: "mapping",
            id: other.id,
            value: { ...other, notes: "ok" },
            readVersion: "1",
          },
          {
            op: "update",
            kind: "mapping",
            id: row.id,
            value: { ...row, review: { status: "approved" } },
            readVersion: "1",
          },
        ],
      },
    });
    expect(response.statusCode).toBe(403);
    expect((await stored(p, other.id))["notes"]).toBe(other["notes"]);
  });
});
