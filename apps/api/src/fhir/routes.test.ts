import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { FastifyInstance, InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import type { Db } from "../db/connect.js";
import { fhirDataDir, igFiles, packageTarball } from "../test-support/fhir-data.js";
import { testAuthenticate, testDb, withDatabase } from "../test-support/test-db.js";
import { fhirStore } from "./store.js";

const PROJECT = readFileSync(
  resolve(import.meta.dirname, "../../../../fixtures/fml-examples/concatenation/project.json"),
  "utf8",
);

describe.skipIf(!withDatabase)("FHIR definition routes on PostgreSQL (ADR-0030, #230)", () => {
  let app: FastifyInstance;
  let db: Db;
  let drop: () => Promise<void>;
  let data: { dir: string; remove: () => Promise<void> };
  let p: string;

  beforeAll(async () => {
    ({ db, drop } = await testDb());
    data = await fhirDataDir();
    const noRegistry: typeof globalThis.fetch = () =>
      Promise.resolve(new Response("", { status: 404 }));
    app = await buildApp({
      version: "0.0.0",
      db,
      authenticate: testAuthenticate,
      fhir: fhirStore({ dataDir: data.dir, fetch: noRegistry }),
    });
    const imported = await as("ada", {
      method: "POST",
      url: "/api/projects:import",
      headers: { "content-type": "application/json" },
      payload: PROJECT,
    });
    expect(imported.statusCode).toBe(201);
    p = imported.json<{ id: string }>().id;
    // bob, a viewer of the project: invited, he joins with his next request.
    const invited = await as("ada", {
      method: "POST",
      url: `/api/projects/${p}/invitations`,
      payload: { email: "bob@example.org", role: "viewer" },
    });
    expect(invited.statusCode).toBeLessThan(300);
    await as("bob", { method: "GET", url: "/api/me" });
  });
  afterAll(async () => {
    await app.close();
    await drop();
    await data.remove();
  });

  const as = (who: string | undefined, options: InjectOptions) =>
    app.inject({
      ...options,
      headers: { ...options.headers, ...(who ? { "x-test-user": who } : {}) },
    });
  const settings = async (packages: { name: string; version: string }[]) => {
    const current = await as("ada", { method: "GET", url: `/api/projects/${p}` });
    const changed = await as("ada", {
      method: "PATCH",
      url: `/api/projects/${p}`,
      headers: { "if-match": String(current.headers.etag) },
      payload: { packages },
    });
    expect(changed.statusCode).toBe(200);
  };

  it("serves the project's index to its members, cacheable under its id", async () => {
    const found = await as("bob", { method: "GET", url: `/api/projects/${p}/fhir-defs` });
    expect(found.statusCode).toBe(200);
    const { indexId, packages } = found.json<{ indexId: string; packages: unknown[] }>();
    expect(packages).toEqual([
      expect.objectContaining({ id: "hl7.fhir.r4.core", version: "4.0.1" }),
    ]);

    const manifest = await as("bob", {
      method: "GET",
      url: `/api/projects/${p}/fhir-defs/${indexId}/index.json`,
    });
    expect(manifest.statusCode).toBe(200);
    expect(manifest.headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(manifest.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
    expect(manifest.json()).toMatchObject({ fhirVersion: "4.0.1" });
    const patient = await as("bob", {
      method: "GET",
      url: `/api/projects/${p}/fhir-defs/${indexId}/types/Patient.json`,
    });
    expect(patient.json()).toMatchObject({ type: "Patient" });

    for (const url of [
      `/api/projects/${p}/fhir-defs/${indexId}/types/Nothing.json`,
      `/api/projects/${p}/fhir-defs/${indexId}/..%2F..%2Fpackages%2Fx.json`,
      `/api/projects/${p}/fhir-defs/${"0".repeat(64)}/index.json`,
    ])
      expect((await as("bob", { method: "GET", url })).statusCode).toBe(404);
  });

  it("refuses non-members as if the project did not exist, and callers without a token", async () => {
    expect(
      (await as("cy", { method: "GET", url: `/api/projects/${p}/fhir-defs` })).statusCode,
    ).toBe(404);
    expect(
      (await as(undefined, { method: "GET", url: `/api/projects/${p}/fhir-defs` })).statusCode,
    ).toBe(401);
  });

  it("says why the definitions are unavailable", async () => {
    await settings([{ name: "missing.ig", version: "1.0.0" }]);
    const found = await as("bob", { method: "GET", url: `/api/projects/${p}/fhir-defs` });
    expect(found.statusCode).toBe(422);
    expect(found.json()).toMatchObject({ code: "fhir-packages-unavailable" });
    await settings([]);
  });

  it("takes uploaded packages from owners only, and builds the index with them", async () => {
    const tgz = Buffer.from(await packageTarball(igFiles()));
    const upload = (who: string, payload: Buffer, type = "application/gzip") =>
      as(who, {
        method: "POST",
        url: `/api/projects/${p}/fhir-packages`,
        headers: { "content-type": type },
        payload,
      });
    expect((await upload("bob", tgz)).statusCode).toBe(403);
    const created = await upload("ada", tgz);
    expect(created.statusCode).toBe(201);
    const uploaded = created.json<{ tarballSha256: string }>();
    expect(uploaded).toEqual({
      id: "example.ig",
      version: "1.0.0",
      fhirVersions: ["4.0.1"],
      tarballSha256: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown,
    });
    expect((await upload("ada", tgz, "application/octet-stream")).statusCode).toBe(200);
    const other = Buffer.from(
      await packageTarball(igFiles("1.0.0", { "x.json": { resourceType: "Basic" } })),
    );
    expect((await upload("ada", other)).json()).toMatchObject({
      code: "package-conflict",
      status: 409,
    });
    expect((await upload("ada", Buffer.from("not a tarball"))).json()).toMatchObject({
      code: "fhir-packages-unavailable",
      status: 422,
    });
    const asJson = await as("ada", {
      method: "POST",
      url: `/api/projects/${p}/fhir-packages`,
      payload: { not: "a tarball" },
    });
    expect(asJson.statusCode).toBe(415);

    expect(
      (await as("bob", { method: "GET", url: `/api/projects/${p}/fhir-packages` })).json(),
    ).toEqual({
      packages: [{ id: "example.ig", version: "1.0.0", tarballSha256: uploaded.tarballSha256 }],
    });

    const before = (await as("bob", { method: "GET", url: `/api/projects/${p}/fhir-defs` })).json<{
      indexId: string;
    }>().indexId;
    await settings([{ name: "example.ig", version: "1.0.0" }]);
    const after = await as("bob", { method: "GET", url: `/api/projects/${p}/fhir-defs` });
    expect(after.statusCode).toBe(200);
    const index = after.json<{ indexId: string; packages: unknown[] }>();
    expect(index.indexId).not.toBe(before);
    expect(index.packages).toContainEqual({
      id: "example.ig",
      version: "1.0.0",
      tarballSha256: uploaded.tarballSha256,
    });
    // The old index is no longer the project's.
    expect(
      (
        await as("bob", {
          method: "GET",
          url: `/api/projects/${p}/fhir-defs/${before}/index.json`,
        })
      ).statusCode,
    ).toBe(404);

    const remove = (who: string) =>
      as(who, { method: "DELETE", url: `/api/projects/${p}/fhir-packages/example.ig/1.0.0` });
    expect((await remove("bob")).statusCode).toBe(403);
    expect((await remove("ada")).statusCode).toBe(204);
    expect((await remove("ada")).statusCode).toBe(404);
    await settings([]);
  });
});
