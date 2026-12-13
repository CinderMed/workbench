import { withoutTrailingSlashes } from "./http.js";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  DAY,
  LOINC,
  SystemNotServed,
  TerminologyUnavailable,
  TtlCache,
  bioPortal,
  fhirServer,
  packageName,
  terminologyFromConfig,
  terminologyService,
  type Fetch,
  type TerminologyProvider,
} from "./index.js";

const recording = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./recordings/${name}.json`, import.meta.url), "utf8"));

interface Call {
  readonly url: string;
  readonly headers: Record<string, string>;
}

/** A fetch that answers from the recordings, by the first route whose text the URL contains. */
function recorded(routes: Record<string, { status: number; body?: unknown; raw?: string }>) {
  const calls: Call[] = [];
  const fetch: Fetch = (input, init) => {
    calls.push({ url: input, headers: (init?.headers ?? {}) as Record<string, string> });
    const route = Object.entries(routes).find(([part]) => input.includes(part));
    if (route === undefined) return Promise.reject(new TypeError("fetch failed"));
    const [, answer] = route;
    return Promise.resolve(
      new Response(answer.raw ?? (answer.body === undefined ? "" : JSON.stringify(answer.body)), {
        status: answer.status,
      }),
    );
  };
  return { fetch, calls };
}

const timingOut: Fetch = () => {
  const error = new Error("The operation timed out.");
  error.name = "TimeoutError";
  return Promise.reject(error);
};

describe("@cindermed/terminology", () => {
  it("exposes its package name", () => {
    expect(packageName).toBe("@cindermed/terminology");
  });
});

describe("server URLs", () => {
  it("drop their trailing slashes in linear time, however many there are", () => {
    expect(withoutTrailingSlashes("https://fhir.example.org/r4///")).toBe(
      "https://fhir.example.org/r4",
    );
    expect(withoutTrailingSlashes("https://fhir.example.org")).toBe("https://fhir.example.org");
    expect(withoutTrailingSlashes("/".repeat(100_000))).toBe("");
  });
});

describe("BioPortal", () => {
  it("searches LOINC with the key in a header, never in the URL", async () => {
    const { fetch, calls } = recorded({
      "/search?": { status: 200, body: recording("bioportal-search") },
    });
    const provider = bioPortal({ apiKey: "secret-key", fetch, url: "https://bp.example/" });
    const results = await provider.search("hemoglobin", LOINC, 10);
    expect(results).toEqual([
      { system: LOINC, code: "718-7", display: "Hemoglobin [Mass/volume] in Blood" },
      { system: LOINC, code: "30350-3", display: "Hemoglobin [Mass/volume] in Arterial blood" },
      { system: LOINC, code: "LP12345-6/group", display: "Hemoglobin panel" },
    ]);
    const [call] = calls;
    expect(call?.url).toContain("https://bp.example/search?");
    expect(call?.url).toContain("ontologies=LOINC");
    expect(call?.url).toContain("pagesize=10");
    expect(call?.url).not.toContain("secret-key");
    expect(call?.headers["authorization"]).toBe("apikey token=secret-key");
    expect(await provider.search("hemoglobin", LOINC, 1)).toHaveLength(1);
  });

  it("looks a code up, and says when BioPortal has no such class", async () => {
    const { fetch, calls } = recorded({
      "LNC%2F718-7": { status: 200, body: recording("bioportal-class") },
      "LNC%2F0000-0": { status: 404, body: recording("bioportal-not-found") },
      "LNC%2FNOCODE": { status: 200, body: { prefLabel: "no id" } },
    });
    const provider = bioPortal({ apiKey: "k", fetch });
    expect(await provider.lookup(LOINC, "718-7")).toEqual({
      found: true,
      coding: { system: LOINC, code: "718-7", display: "Hemoglobin [Mass/volume] in Blood" },
    });
    expect(calls[0]?.url).toContain(
      "https://data.bioontology.org/ontologies/LOINC/classes/http%3A%2F%2Fpurl.bioontology.org%2Fontology%2FLNC%2F718-7",
    );
    expect(await provider.lookup(LOINC, "0000-0")).toEqual({ found: false });
    expect(await provider.lookup(LOINC, "NOCODE")).toEqual({ found: false });
  });

  it("is unavailable when it cannot answer, and serves only LOINC", async () => {
    const answers = [
      { status: 401, body: {} },
      { status: 500, body: {} },
      { status: 429, body: {} },
      { status: 400, body: {} },
      { status: 200, raw: "<html>" },
      { status: 200, body: { nothing: true } },
    ];
    for (const answer of answers) {
      const { fetch } = recorded({ "/search?": answer });
      await expect(bioPortal({ apiKey: "k", fetch }).search("x", LOINC, 5)).rejects.toBeInstanceOf(
        TerminologyUnavailable,
      );
    }
    const { fetch } = recorded({ "/classes/": { status: 400, body: {} } });
    await expect(bioPortal({ apiKey: "k", fetch }).lookup(LOINC, "1")).rejects.toThrow(
      "BioPortal: lookup answered 400",
    );
    await expect(
      bioPortal({ apiKey: "k", fetch: timingOut }).search("x", LOINC, 5),
    ).rejects.toThrow("BioPortal: the request timed out");
    await expect(
      bioPortal({ apiKey: "k", fetch }).search("x", "http://snomed.info/sct", 5),
    ).rejects.toThrow("BioPortal does not serve http://snomed.info/sct");
  });
});

describe("FHIR terminology server", () => {
  it("searches with $expand and Basic authentication, keeping only codes of the system", async () => {
    const { fetch, calls } = recorded({ $expand: { status: 200, body: recording("fhir-expand") } });
    const provider = fhirServer({ username: "user", password: "pass", fetch });
    expect(await provider.search("hemoglobin", LOINC, 20)).toEqual([
      {
        system: LOINC,
        code: "718-7",
        display: "Hemoglobin [Mass/volume] in Blood",
        version: "2.81",
      },
      { system: LOINC, code: "LA6111-4", display: "0", version: "2.81" },
    ]);
    const [call] = calls;
    expect(call?.url).toContain("https://fhir.loinc.org/ValueSet/$expand?");
    expect(call?.url).toContain("url=http%3A%2F%2Floinc.org%2Fvs");
    expect(call?.url).toContain("filter=hemoglobin");
    expect(call?.url).toContain("count=20");
    expect(call?.headers["authorization"]).toBe(
      `Basic ${Buffer.from("user:pass").toString("base64")}`,
    );
  });

  it("finds nothing in an empty expansion, and works without credentials", async () => {
    const { fetch, calls } = recorded({
      $expand: { status: 200, body: recording("fhir-expand-empty") },
    });
    const provider = fhirServer({ url: "https://tx.example/fhir/", fetch });
    expect(await provider.search("zzz", LOINC, 5)).toEqual([]);
    expect(calls[0]?.url).toContain("https://tx.example/fhir/ValueSet/$expand?");
    expect(calls[0]?.headers["authorization"]).toBeUndefined();
  });

  it("looks a code up, and reads not found from a 404 or an OperationOutcome", async () => {
    const { fetch } = recorded({
      "code=718-7": { status: 200, body: recording("fhir-lookup") },
      "code=0000-0": { status: 404, body: recording("fhir-not-found") },
      "code=1111-1": { status: 400, body: recording("fhir-not-found") },
      "code=2222-2": { status: 200, body: { resourceType: "Parameters", parameter: [] } },
      "code=3333-3": {
        status: 400,
        body: { resourceType: "OperationOutcome", issue: [{ code: "invalid" }] },
      },
      "code=4444-4": { status: 200, body: { resourceType: "Parameters" } },
    });
    const provider = fhirServer({ username: "u", password: "p", fetch });
    expect(await provider.lookup(LOINC, "718-7")).toEqual({
      found: true,
      coding: {
        system: LOINC,
        code: "718-7",
        display: "Hemoglobin [Mass/volume] in Blood",
        version: "2.81",
      },
    });
    expect(await provider.lookup(LOINC, "0000-0")).toEqual({ found: false });
    expect(await provider.lookup(LOINC, "1111-1")).toEqual({ found: false });
    expect(await provider.lookup(LOINC, "2222-2")).toEqual({
      found: true,
      coding: { system: LOINC, code: "2222-2" },
    });
    await expect(provider.lookup(LOINC, "3333-3")).rejects.toThrow("$lookup answered 400");
    await expect(provider.lookup(LOINC, "4444-4")).rejects.toThrow("has no parameters");
  });

  it("is unavailable when it cannot answer", async () => {
    for (const answer of [
      { status: 403, body: {} },
      { status: 503, body: {} },
      { status: 400, body: {} },
      { status: 200, body: { expansion: { contains: "no" } } },
    ]) {
      const { fetch } = recorded({ $expand: answer });
      await expect(fhirServer({ fetch }).search("x", LOINC, 5)).rejects.toBeInstanceOf(
        TerminologyUnavailable,
      );
    }
    await expect(fhirServer({ fetch: recorded({}).fetch }).lookup(LOINC, "1")).rejects.toThrow(
      "FHIR terminology server: the request failed",
    );
    await expect(fhirServer().lookup("http://snomed.info/sct", "1")).rejects.toThrow(
      "does not serve",
    );
  });
});

describe("the cache", () => {
  it("keeps answers for a day and drops the oldest past its size", () => {
    let now = 0;
    const cache = new TtlCache<number>(DAY, 2, () => now);
    cache.set("a", 1);
    cache.set("b", 2);
    expect(cache.get("a")).toBe(1);
    cache.set("c", 3);
    expect(cache.size).toBe(2);
    expect(cache.get("a")).toBeUndefined();
    now = DAY;
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("missing")).toBeUndefined();
    expect(new TtlCache<number>().get("x")).toBeUndefined();
  });
});

describe("the terminology service", () => {
  /** A provider whose calls are recorded in `spies`. */
  const provider = (
    id: TerminologyProvider["id"],
    behaviour: {
      search?: () => Promise<never> | Promise<unknown[]>;
      lookup?: () => Promise<unknown>;
    },
  ): TerminologyProvider & {
    spies: { search: ReturnType<typeof vi.fn>; lookup: ReturnType<typeof vi.fn> };
  } => {
    const search = vi.fn(
      behaviour.search ?? (() => Promise.resolve([{ system: LOINC, code: id }])),
    );
    const lookup = vi.fn(
      behaviour.lookup ??
        (() => Promise.resolve({ found: true, coding: { system: LOINC, code: id } })),
    );
    return {
      id,
      systems: [LOINC],
      search: search as never,
      lookup: lookup as never,
      spies: { search, lookup },
    };
  };
  const down = () => Promise.reject(new TerminologyUnavailable(`down`));

  it("falls back to the next provider when one is down, and caches the answer for a day", async () => {
    let now = 0;
    const first = provider("bioportal", { search: down });
    const second = provider("fhirServer", {});
    const service = terminologyService({
      search: [first, second],
      lookup: [second, first],
      cache: { now: () => now },
    });
    expect(service.systems).toEqual([LOINC]);
    expect(await service.search(" Hemoglobin ", LOINC, 5)).toEqual({
      results: [{ system: LOINC, code: "fhirServer" }],
      provider: "fhirServer",
    });
    await service.search("hemoglobin", LOINC, 5);
    expect(second.spies.search).toHaveBeenCalledTimes(1);
    expect(second.spies.search).toHaveBeenCalledWith("Hemoglobin", LOINC, 5);
    now = DAY + 1;
    await service.search("hemoglobin", LOINC, 5);
    expect(second.spies.search).toHaveBeenCalledTimes(2);

    expect(await service.lookup(LOINC, " 718-7 ")).toMatchObject({
      found: true,
      provider: "fhirServer",
    });
    await service.lookup(LOINC, "718-7");
    expect(second.spies.lookup).toHaveBeenCalledTimes(1);
  });

  it("takes not found from a working server, and fails when every provider is down", async () => {
    const notFound = provider("fhirServer", { lookup: () => Promise.resolve({ found: false }) });
    const other = provider("bioportal", {});
    const service = terminologyService({ search: [other], lookup: [notFound, other] });
    expect(await service.lookup(LOINC, "0000-0")).toEqual({ found: false, provider: "fhirServer" });
    expect(other.spies.lookup).not.toHaveBeenCalled();

    const allDown = terminologyService({
      search: [provider("bioportal", { search: down }), provider("fhirServer", { search: down })],
      lookup: [],
    });
    await expect(allDown.search("x", LOINC, 5)).rejects.toThrow("down; down");
    await expect(allDown.search("x", "http://snomed.info/sct", 5)).rejects.toBeInstanceOf(
      SystemNotServed,
    );
    const broken = terminologyService({
      search: [provider("bioportal", { search: () => Promise.reject(new Error("bug")) })],
      lookup: [],
    });
    await expect(broken.search("x", LOINC, 5)).rejects.toThrow("bug");
  });

  it("is built from the configuration, or off without any provider", async () => {
    expect(terminologyFromConfig({})).toBeUndefined();
    const { fetch, calls } = recorded({
      "/search?": { status: 500 },
      $expand: { status: 200, body: recording("fhir-expand") },
      $lookup: { status: 200, body: recording("fhir-lookup") },
    });
    const both = terminologyFromConfig({
      bioportalApiKey: "k",
      loinc: { username: "u", password: "p", url: "https://tx.example" },
      fetch,
      timeout: 1000,
    });
    expect((await both?.search("hemoglobin", LOINC, 5))?.provider).toBe("fhirServer");
    expect((await both?.lookup(LOINC, "718-7"))?.provider).toBe("fhirServer");
    expect(calls.map((c) => new URL(c.url).host)).toEqual([
      "data.bioontology.org",
      "tx.example",
      "tx.example",
    ]);
    const bioportalOnly = terminologyFromConfig({ bioportalApiKey: "k", fetch });
    expect(bioportalOnly?.systems).toEqual([LOINC]);
    const loincOnly = terminologyFromConfig({ loinc: { username: "u", password: "p" }, fetch });
    expect((await loincOnly?.search("hemoglobin", LOINC, 5))?.provider).toBe("fhirServer");
  });
});
