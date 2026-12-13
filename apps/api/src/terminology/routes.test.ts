import {
  LOINC,
  SystemNotServed,
  type TerminologyService,
  TerminologyUnavailable,
} from "@cindermed/terminology";
import Fastify, { type FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { ProblemError, sendProblem } from "../problem.js";
import { testAuthenticate, testDb, withDatabase } from "../test-support/test-db.js";
import { MAX_RESULTS, terminologyRoutes } from "./routes.js";

/** The routes alone, with the API's problem details, on a service the test controls. */
async function routesOn(service: TerminologyService | undefined): Promise<FastifyInstance> {
  const app = Fastify({ ajv: { customOptions: { removeAdditional: false, coerceTypes: false } } });
  app.setErrorHandler((error: unknown, _request, reply) => {
    if (error instanceof ProblemError) return sendProblem(reply, error.problem);
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    return reply.status(status).send({ status });
  });
  terminologyRoutes(app, service);
  await app.ready();
  return app;
}

const hemoglobin = { system: LOINC, code: "718-7", display: "Hemoglobin [Mass/volume] in Blood" };

const searchFound = () =>
  vi.fn(() => Promise.resolve({ results: [hemoglobin], provider: "bioportal" as const }));
const lookupFound = () =>
  vi.fn(() =>
    Promise.resolve({ found: true as const, coding: hemoglobin, provider: "fhirServer" as const }),
  );

function fakeService(overrides: Partial<TerminologyService> = {}): TerminologyService {
  return { systems: [LOINC], search: searchFound(), lookup: lookupFound(), ...overrides };
}

describe("terminology routes (E2)", () => {
  it("says whether search is on, and for which systems", async () => {
    const on = await routesOn(fakeService());
    expect((await on.inject({ url: "/api/terminology" })).json()).toEqual({
      search: true,
      systems: [LOINC],
    });
    const off = await routesOn(undefined);
    expect((await off.inject({ url: "/api/terminology" })).json()).toEqual({
      search: false,
      systems: [],
    });
    const refused = await off.inject({ url: `/api/terminology/search?q=hb&system=${LOINC}` });
    expect(refused.statusCode).toBe(503);
    expect(refused.json()).toMatchObject({ code: "terminology-off" });
    const lookup = await off.inject({ url: `/api/terminology/lookup?system=${LOINC}&code=1` });
    expect(lookup.json()).toMatchObject({ code: "terminology-off" });
  });

  it("searches with a default limit, and checks the query", async () => {
    const search = searchFound();
    const app = await routesOn(fakeService({ search }));
    const found = await app.inject({
      url: `/api/terminology/search?q=hemoglobin&system=${encodeURIComponent(LOINC)}`,
    });
    expect(found.statusCode).toBe(200);
    expect(found.json()).toEqual({ results: [hemoglobin], provider: "bioportal" });
    expect(search).toHaveBeenCalledWith("hemoglobin", LOINC, 20);
    await app.inject({ url: `/api/terminology/search?q=hb&system=${LOINC}&limit=5` });
    expect(search).toHaveBeenLastCalledWith("hb", LOINC, 5);

    for (const query of [
      "q=h&system=x",
      "q=%20%20&system=x",
      "system=x",
      "q=hb",
      `q=hb&system=x&limit=${String(MAX_RESULTS + 1)}`,
      "q=hb&system=x&other=1",
    ]) {
      const bad = await app.inject({ url: `/api/terminology/search?${query}` });
      expect(bad.statusCode, query).toBe(400);
    }
  });

  it("looks a code up", async () => {
    const lookup = lookupFound();
    const app = await routesOn(fakeService({ lookup }));
    const found = await app.inject({
      url: `/api/terminology/lookup?system=${encodeURIComponent(LOINC)}&code=718-7`,
    });
    expect(found.json()).toEqual({ found: true, coding: hemoglobin, provider: "fhirServer" });
    expect(lookup).toHaveBeenCalledWith(LOINC, "718-7");
    expect((await app.inject({ url: `/api/terminology/lookup?system=${LOINC}` })).statusCode).toBe(
      400,
    );
  });

  it("answers 503 when the servers are down and 400 for a system they do not serve", async () => {
    const app = await routesOn(
      fakeService({
        search: () =>
          Promise.reject(new TerminologyUnavailable("BioPortal: the request timed out")),
        lookup: () => Promise.reject(new SystemNotServed("http://snomed.info/sct")),
      }),
    );
    const down = await app.inject({ url: `/api/terminology/search?q=hb&system=${LOINC}` });
    expect(down.statusCode).toBe(503);
    expect(down.json()).toMatchObject({
      code: "terminology-unavailable",
      detail: "BioPortal: the request timed out",
    });
    const snomed = await app.inject({
      url: "/api/terminology/lookup?system=http://snomed.info/sct&code=1",
    });
    expect(snomed.statusCode).toBe(400);
    expect(snomed.json()).toMatchObject({ code: "system-not-served" });

    const bug = await routesOn(fakeService({ search: () => Promise.reject(new Error("bug")) }));
    expect(
      (await bug.inject({ url: `/api/terminology/search?q=hb&system=${LOINC}` })).statusCode,
    ).toBe(500);
  });
});

describe.skipIf(!withDatabase)("terminology routes in the API (E2)", () => {
  let app: FastifyInstance;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    const test = await testDb();
    drop = test.drop;
    app = await buildApp({
      version: "0.0.0",
      db: test.db,
      authenticate: testAuthenticate,
      terminology: fakeService(),
    });
  });
  afterAll(async () => {
    await app.close();
    await drop();
  });

  it("serves signed-in users only", async () => {
    const url = `/api/terminology/search?q=hb&system=${encodeURIComponent(LOINC)}`;
    expect((await app.inject({ url })).statusCode).toBe(401);
    const signedIn = await app.inject({ url, headers: { "x-test-user": "ada" } });
    expect(signedIn.statusCode).toBe(200);
    expect(signedIn.json<{ results: unknown[] }>().results).toEqual([hemoglobin]);
  });
});
