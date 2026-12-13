import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type ProjectFile, type ValueMap, parseProject } from "@cindermed/model";
import {
  LOINC,
  type LookupAnswer,
  type TerminologyService,
  TerminologyUnavailable,
} from "@cindermed/terminology";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { VersionedChange } from "../projects/versioned-change.js";
import { testAuthenticate, testDb, withDatabase } from "../test-support/test-db.js";
import { hasCodings, verifyChanges } from "./verify.js";

const NOW = new Date("2026-12-13T10:00:00.000Z");
const checkedAt = NOW.toISOString();
const SNOMED = "http://snomed.info/sct";

/** Synthetic LOINC answers: 718-7 exists, everything else does not. */
const known: Record<string, { display: string; version: string }> = {
  "718-7": { display: "Hemoglobin [Mass/volume] in Blood", version: "2.77" },
};
const answers = () =>
  vi.fn((system: string, code: string): Promise<LookupAnswer> => {
    const found = known[code];
    return Promise.resolve(
      found === undefined
        ? { found: false, provider: "fhirServer" }
        : { found: true, coding: { system, code, ...found }, provider: "fhirServer" },
    );
  });
function service(lookup: TerminologyService["lookup"] = answers()): TerminologyService {
  return { systems: [LOINC], search: vi.fn(), lookup };
}

const map = (entries: ValueMap["entries"]): ValueMap => ({
  id: "vm_lab",
  name: "lab",
  target: "CodeableConcept",
  entries,
});
const entry = (sourceValue: string, target: Record<string, unknown>) =>
  ({ sourceValue, target, action: { kind: "use" } }) as ValueMap["entries"][number];

const stored = (valueMap: ValueMap) => ({ valueMaps: [valueMap] }) as unknown as ProjectFile;
const update = (valueMap: ValueMap): VersionedChange => ({
  op: "update",
  kind: "valueMap",
  id: valueMap.id,
  value: valueMap,
});
const targets = (changes: readonly VersionedChange[]) =>
  (changes[0] as { value: ValueMap }).value.entries.map((e) => e.target);

describe("the terminology check of saved codes (E4)", () => {
  it("verifies a new code, fills its display and version, and flags a display or a code it does not know", async () => {
    const answer = answers();
    const lookup = service(answer);
    const changes = [
      update(
        map([
          entry("1", { system: LOINC, code: "718-7" }),
          entry("2", {
            system: LOINC,
            code: "718-7",
            display: " hemoglobin  [mass/volume] in blood",
          }),
          entry("3", { system: LOINC, code: "718-7", display: "Haemoglobin" }),
          entry("4", { system: LOINC, code: "0000-0", verification: { status: "verified" } }),
        ]),
      ),
    ];
    const verified = await verifyChanges(changes, undefined, { service: lookup, now: () => NOW });
    expect(targets(verified)).toEqual([
      {
        system: LOINC,
        code: "718-7",
        display: "Hemoglobin [Mass/volume] in Blood",
        version: "2.77",
        verification: { status: "verified", checkedAt },
      },
      {
        system: LOINC,
        code: "718-7",
        display: " hemoglobin  [mass/volume] in blood",
        version: "2.77",
        verification: { status: "verified", checkedAt },
      },
      {
        system: LOINC,
        code: "718-7",
        display: "Haemoglobin",
        version: "2.77",
        verification: {
          status: "displayMismatch",
          checkedAt,
          serverDisplay: "Hemoglobin [Mass/volume] in Blood",
        },
      },
      // The client's "verified" is not trusted: the server says.
      { system: LOINC, code: "0000-0", verification: { status: "notFound", checkedAt } },
    ]);
    // One lookup per code, however many entries use it.
    expect(answer).toHaveBeenCalledTimes(2);
    // The input is not changed.
    expect(targets(changes)[0]).toEqual({ system: LOINC, code: "718-7" });
  });

  it("keeps the stored check of an unchanged code, and checks only what changed", async () => {
    const before = map([
      entry("1", {
        system: LOINC,
        code: "718-7",
        display: "Hemoglobin [Mass/volume] in Blood",
        verification: { status: "verified", checkedAt: "2026-12-01T00:00:00Z" },
      }),
    ]);
    const answer = answers();
    const lookup = service(answer);
    const [change] = await verifyChanges(
      [
        update(
          map([
            // As the browser sends it after a reload, or with a status it made up: the stored one wins.
            entry("1", {
              system: LOINC,
              code: "718-7",
              display: "Hemoglobin [Mass/volume] in Blood",
              verification: { status: "manual" },
            }),
          ]),
        ),
      ],
      stored(before),
      { service: lookup, now: () => NOW },
    );
    expect(targets(change === undefined ? [] : [change])).toEqual([before.entries[0].target]);
    expect(answer).not.toHaveBeenCalled();
  });

  it("keeps manual on a system it does not serve, and drops a status the client made up", async () => {
    const [change] = await verifyChanges(
      [
        update(
          map([
            entry("1", { system: SNOMED, code: "1", verification: { status: "manual" } }),
            entry("2", { system: SNOMED, code: "2", verification: { status: "verified" } }),
          ]),
        ),
      ],
      undefined,
      { service: service(), now: () => NOW },
    );
    expect(targets(change === undefined ? [] : [change])).toEqual([
      { system: SNOMED, code: "1", verification: { status: "manual" } },
      { system: SNOMED, code: "2" },
    ]);
    // Without a terminology service, the same.
    const [alone] = await verifyChanges(
      [
        update(
          map([entry("1", { system: LOINC, code: "718-7", verification: { status: "verified" } })]),
        ),
      ],
      undefined,
    );
    expect(targets(alone === undefined ? [] : [alone])).toEqual([{ system: LOINC, code: "718-7" }]);
  });

  it("saves a code unverified when the servers are down or too slow", async () => {
    const down = service(() => Promise.reject(new TerminologyUnavailable("fhirServer: 503")));
    const [first] = await verifyChanges(
      [
        update(
          map([entry("1", { system: LOINC, code: "718-7", verification: { status: "manual" } })]),
        ),
      ],
      undefined,
      { service: down },
    );
    expect(targets(first === undefined ? [] : [first])).toEqual([{ system: LOINC, code: "718-7" }]);

    const slow = service(() => new Promise<LookupAnswer>(() => undefined));
    const [second] = await verifyChanges(
      [update(map([entry("1", { system: LOINC, code: "718-7" })]))],
      undefined,
      { service: slow, budget: 20 },
    );
    expect(targets(second === undefined ? [] : [second])).toEqual([
      { system: LOINC, code: "718-7" },
    ]);

    // A spent budget starts no lookup.
    const answer = answers();
    const lookup = service(answer);
    await verifyChanges([update(map([entry("1", { system: LOINC, code: "718-7" })]))], undefined, {
      service: lookup,
      budget: 0,
    });
    expect(answer).not.toHaveBeenCalled();
  });

  it("checks codes anywhere in an object, and leaves deletes and objects without codes alone", async () => {
    const role = {
      op: "create",
      kind: "instance",
      value: {
        id: "ins_obs",
        fixedValues: [
          {
            path: "code",
            value: { type: "CodeableConcept", coding: { system: LOINC, code: "718-7" } },
          },
        ],
      },
    } as unknown as VersionedChange;
    const plain = { op: "delete", kind: "mapping", id: "map_1" } as VersionedChange;
    expect(hasCodings([plain])).toBe(false);
    expect(hasCodings([plain, role])).toBe(true);
    const [deleted, created] = await verifyChanges([plain, role], undefined, {
      service: service(),
      now: () => NOW,
    });
    expect(deleted).toBe(plain);
    expect(JSON.stringify(created)).toContain('"verification":{"status":"verified"');
  });
});

describe.skipIf(!withDatabase)("codes checked when saved through the API (E4)", () => {
  let app: FastifyInstance;
  let drop: () => Promise<void>;
  const lookup = service();
  beforeAll(async () => {
    const test = await testDb();
    drop = test.drop;
    app = await buildApp({
      version: "0.0.0",
      db: test.db,
      authenticate: testAuthenticate,
      terminology: lookup,
    });
  });
  afterAll(async () => {
    await app.close();
    await drop();
  });

  it("verifies a value map's new code on a batch, a create and a replace", async () => {
    const text = readFileSync(
      resolve(import.meta.dirname, "../../../../fixtures/fml-examples/metastra/project.json"),
      "utf8",
    );
    const project = parseProject(text).project;
    if (project === undefined) throw new Error("fixture changed");
    const headers = { "x-test-user": "ada" };
    const imported = await app.inject({
      method: "POST",
      url: "/api/projects:import",
      headers,
      payload: project,
    });
    const { id } = imported.json<{ id: string }>();
    const read = async (mapId: string) => {
      const response = await app.inject({
        url: `/api/projects/${id}/entities/valueMap/${mapId}`,
        headers,
      });
      const { value, version } = response.json<{ value: ValueMap; version: string }>();
      return { ...value, version };
    };

    const painLevel = project.valueMaps.find((v) => v.name === "painLevel");
    if (painLevel === undefined) throw new Error("fixture changed");
    const current = await read(painLevel.id);
    const changed: ValueMap = {
      ...painLevel,
      entries: painLevel.entries.map((e, i) =>
        i === 0 ? { ...e, target: { system: LOINC, code: "718-7", display: "Haemoglobin" } } : e,
      ) as ValueMap["entries"],
    };
    const batch = await app.inject({
      method: "POST",
      url: `/api/projects/${id}/entities:batch`,
      headers,
      payload: {
        changes: [
          {
            op: "update",
            kind: "valueMap",
            id: painLevel.id,
            value: changed,
            readVersion: current.version,
          },
        ],
      },
    });
    expect(batch.statusCode).toBe(200);
    const saved = await read(painLevel.id);
    expect(saved.entries[0].target).toMatchObject({
      version: "2.77",
      verification: {
        status: "displayMismatch",
        serverDisplay: "Hemoglobin [Mass/volume] in Blood",
      },
    });
    // The other entries keep their stored checks (manual SNOMED CT codes).
    expect(saved.entries[1]).toEqual(painLevel.entries[1]);

    const created = await app.inject({
      method: "POST",
      url: `/api/projects/${id}/entities/valueMap`,
      headers,
      payload: {
        value: {
          id: "vm_new",
          name: "newLab",
          target: "Coding",
          entries: [
            {
              sourceValue: "1",
              target: { system: LOINC, code: "9999-9" },
              action: { kind: "use" },
            },
          ],
        },
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json<{ value: ValueMap }>().value.entries[0].target).toMatchObject({
      verification: { status: "notFound" },
    });

    const fresh = await read("vm_new");
    const replaced = await app.inject({
      method: "PUT",
      url: `/api/projects/${id}/entities/valueMap/vm_new`,
      headers: { ...headers, "if-match": `"${fresh.version}"` },
      payload: {
        value: {
          id: "vm_new",
          name: "newLab",
          target: "Coding",
          entries: [
            { sourceValue: "1", target: { system: LOINC, code: "718-7" }, action: { kind: "use" } },
          ],
        },
      },
    });
    expect(replaced.statusCode).toBe(200);
    expect((await read("vm_new")).entries[0].target).toMatchObject({
      display: "Hemoglobin [Mass/volume] in Blood",
      verification: { status: "verified" },
    });
  });
});
