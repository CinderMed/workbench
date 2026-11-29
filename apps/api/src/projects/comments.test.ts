import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  type ProjectFile,
  parseProject,
  serializeProject,
  validateProjectSchema,
} from "@cindermed/model";
import type { FastifyInstance, InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import type { Db } from "../db/connect.js";
import type { MemberRole } from "../db/schema.js";
import { testAuthenticate, testDb, withDatabase } from "../test-support/test-db.js";

const metastraText = readFileSync(
  resolve(import.meta.dirname, "../../../../fixtures/fml-examples/metastra/project.json"),
  "utf8",
);
const metastra = (): ProjectFile => {
  const parsed = parseProject(metastraText).project;
  if (parsed === undefined) throw new Error("fixture is not valid");
  return parsed;
};
/** Metastra without the comments it ships with, so each test sees only its own. */
const quiet = (): ProjectFile => {
  const file = metastra();
  for (const list of [
    file.mappings,
    file.instances,
    file.valueMaps,
    file.sources.flatMap((s) => s.columns),
  ])
    for (const object of list as { review?: { comments?: unknown[] } }[])
      delete object.review?.comments;
  return file;
};

interface Comment {
  id: string;
  target: { kind: string; id: string };
  version: string;
  author: string;
  text: string;
  replyTo?: string;
  resolved?: boolean;
  on?: { field?: string; entry?: string };
}

describe.skipIf(!withDatabase)("comments (A6, #43)", () => {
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
  /** Metastra owned by ada; bob a mapper, cy a reviewer, eve a viewer. */
  const project = async (file: ProjectFile = quiet()) => {
    counter += 1;
    const id = `prj_cmt${String(counter).padStart(5, "0")}`;
    const created = await as("ada", {
      method: "POST",
      url: "/api/projects:import",
      payload: { ...file, project: { ...file.project, id } },
    });
    expect(created.statusCode).toBe(201);
    for (const [who, role] of [
      ["bob", "mapper"],
      ["cy", "reviewer"],
      ["eve", "viewer"],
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
    return id;
  };
  const comment = (who: string, p: string, body: Record<string, unknown>) =>
    as(who, { method: "POST", url: `/api/projects/${p}/comments`, payload: body });
  const list = async (p: string, query = "", who = "ada") =>
    (await as(who, { method: "GET", url: `/api/projects/${p}/comments${query}` })).json<
      Comment[]
    >();
  const exported = async (p: string) =>
    JSON.parse(
      (
        await as("ada", {
          method: "POST",
          url: `/api/projects/${p}/exports`,
          payload: { format: "json" },
        })
      ).body,
    ) as ProjectFile;
  const row = { kind: "mapping", id: "map_0001" };

  it("keeps a file's comments as rows of their own and writes them back in review.comments", async () => {
    const file = quiet();
    const [first] = file.mappings;
    if (first === undefined) throw new Error("fixture changed");
    first.review = {
      status: "toReview",
      comments: [
        {
          id: "cmt_file0001",
          author: "Ada",
          createdAt: "2026-11-29T10:00:00Z",
          text: "Is this the right unit?",
          on: { field: "transform" },
        },
        {
          id: "cmt_file0002",
          author: "Bob",
          createdAt: "2026-11-29T10:05:00Z",
          text: "Yes",
          replyTo: "cmt_file0001",
        },
      ],
    };
    const p = await project(file);
    const stored = await db
      .selectFrom("entities")
      .select(["id", "parent_id"])
      .where("project_id", "=", p)
      .where("kind", "=", "comment")
      .execute();
    expect(stored).toEqual([
      { id: "cmt_file0001", parent_id: "mapping/map_0001" },
      { id: "cmt_file0002", parent_id: "mapping/map_0001" },
    ]);
    expect(serializeProject(await exported(p))).toBe(
      serializeProject({ ...file, project: { ...file.project, id: p } }),
    );
    expect((await list(p, "?target=mapping/map_0001")).map((c) => c.id)).toEqual([
      "cmt_file0001",
      "cmt_file0002",
    ]);
  });

  it("comments on a row, a cell and a value-map entry, and threads replies on their root", async () => {
    const p = await project();
    const onRow = await comment("bob", p, {
      target: row,
      text: "  Should this be valueQuantity?  ",
    });
    expect(onRow.statusCode).toBe(201);
    const root = onRow.json<Comment>();
    expect(root).toMatchObject({
      target: row,
      author: "Bob",
      text: "Should this be valueQuantity?",
      version: "1",
    });
    expect(root.id).toMatch(/^cmt_[a-z0-9]{16}$/);
    const answer = (
      await comment("cy", p, { target: row, text: "Yes", replyTo: root.id })
    ).json<Comment>();
    const again = (
      await comment("bob", p, { target: row, text: "Done", replyTo: answer.id })
    ).json<Comment>();
    expect([answer.replyTo, again.replyTo]).toEqual([root.id, root.id]);
    const onCell = await comment("bob", p, { target: row, text: "Path?", on: { field: "path" } });
    expect(onCell.json()).toMatchObject({ on: { field: "path" } });
    // A value map without a review gets one (status todo) for its comments.
    const onEntry = await comment("cy", p, {
      target: { kind: "valueMap", id: "vm_gender" },
      text: "Use the SNOMED code",
      on: { entry: "Female" },
    });
    expect(onEntry.statusCode).toBe(201);
    const map = (await exported(p)).valueMaps.find((v) => v.id === "vm_gender");
    expect(map?.review).toMatchObject({
      status: "todo",
      comments: [{ text: "Use the SNOMED code", on: { entry: "Female" } }],
    });
    expect(validateProjectSchema(await exported(p))).toEqual([]);

    for (const bad of [
      { target: { kind: "valueMap", id: "vm_gender" }, text: "x", on: { entry: "Other" } },
      { target: row, text: "x", on: { entry: "Female" } },
      { target: row, text: "x", replyTo: "cmt_missing01" },
      { target: row, text: "   " },
    ])
      expect([bad, (await comment("bob", p, bad)).statusCode]).toEqual([bad, 422]);
    expect(
      (await comment("bob", p, { target: { kind: "mapping", id: "map_missing1" }, text: "x" }))
        .statusCode,
    ).toBe(404);
    expect(
      (await comment("bob", p, { target: row, text: "x", on: { field: "path", entry: "a" } }))
        .statusCode,
    ).toBe(400);
    expect((await comment("eve", p, { target: row, text: "x" })).statusCode).toBe(403);
  });

  it("resolves and reopens, lets only the author change a text, and refuses a stale version", async () => {
    const p = await project();
    const c = (await comment("bob", p, { target: row, text: "First" })).json<Comment>();
    const patch = (who: string, body: unknown, version: string) =>
      as(who, {
        method: "PATCH",
        url: `/api/projects/${p}/comments/${c.id}`,
        headers: { "if-match": `"${version}"` },
        payload: body as object,
      });
    expect((await patch("cy", { resolved: true }, "1")).json()).toMatchObject({
      resolved: true,
      version: "2",
    });
    expect((await patch("cy", { text: "Changed" }, "2")).statusCode).toBe(403);
    expect((await patch("bob", { text: "Second" }, "1")).statusCode).toBe(409);
    expect((await patch("bob", { text: "Second", resolved: false }, "2")).json()).toMatchObject({
      text: "Second",
      resolved: false,
      version: "3",
    });
    expect((await patch("eve", { resolved: true }, "3")).statusCode).toBe(403);
    expect(
      (
        await as("bob", {
          method: "PATCH",
          url: `/api/projects/${p}/comments/${c.id}`,
          payload: { resolved: true },
        })
      ).statusCode,
    ).toBe(428);
  });

  it("filters the unresolved comments and those that mention me", async () => {
    const p = await project();
    const a = (
      await comment("ada", p, { target: row, text: "@Bob can you check this?" })
    ).json<Comment>();
    await comment("ada", p, { target: row, text: "A note for @cy" });
    await as("ada", {
      method: "PATCH",
      url: `/api/projects/${p}/comments/${a.id}`,
      headers: { "if-match": '"1"' },
      payload: { resolved: true },
    });
    expect((await list(p, "?mentions=me", "bob")).map((x) => x.text)).toEqual([
      "@Bob can you check this?",
    ]);
    expect((await list(p, "?mentions=me", "cy")).map((x) => x.text)).toEqual(["A note for @cy"]);
    expect((await list(p, "?unresolved=true")).map((x) => x.text)).toEqual(["A note for @cy"]);
    expect(
      (await as("ada", { method: "GET", url: `/api/projects/${p}/comments?mentions=you` }))
        .statusCode,
    ).toBe(400);
  });

  it("deletes a thread with its first comment, for its author or an owner", async () => {
    const p = await project();
    const root = (await comment("bob", p, { target: row, text: "Root" })).json<Comment>();
    await comment("cy", p, { target: row, text: "Reply", replyTo: root.id });
    const del = (who: string, id: string) =>
      as(who, {
        method: "DELETE",
        url: `/api/projects/${p}/comments/${id}`,
        headers: { "if-match": '"1"' },
      });
    expect((await del("cy", root.id)).statusCode).toBe(403);
    expect((await del("bob", root.id)).statusCode).toBe(204);
    expect(await list(p)).toEqual([]);
    expect(validateProjectSchema(await exported(p))).toEqual([]);
    const other = (await comment("bob", p, { target: row, text: "Another" })).json<Comment>();
    expect((await del("ada", other.id)).statusCode).toBe(204);
  });

  it("keeps comments when their object changes, and deletes them with it", async () => {
    const p = await project();
    await comment("bob", p, { target: row, text: "Keep me" });
    // The grid saves the row with its comments as it read them, stale or not: they stay as stored.
    const read = (
      await as("bob", { method: "GET", url: `/api/projects/${p}/entities/mapping/map_0001` })
    ).json<{ version: string; value: Record<string, unknown> }>();
    const saved = await as("bob", {
      method: "PUT",
      url: `/api/projects/${p}/entities/mapping/map_0001`,
      headers: { "if-match": `"${read.version}"` },
      payload: {
        value: {
          ...read.value,
          notes: "changed",
          review: { ...(read.value["review"] as object), comments: [] },
        },
      },
    });
    expect(saved.statusCode).toBe(200);
    expect((await list(p)).map((c) => c.text)).toEqual(["Keep me"]);
    const after = (
      await as("bob", { method: "GET", url: `/api/projects/${p}/entities/mapping/map_0001` })
    ).json<{ version: string }>();
    expect(
      (
        await as("bob", {
          method: "DELETE",
          url: `/api/projects/${p}/entities/mapping/map_0001`,
          headers: { "if-match": `"${after.version}"` },
        })
      ).statusCode,
    ).toBe(204);
    expect(await list(p)).toEqual([]);
  });
});
