import { describe, expect, it, vi } from "vitest";
import type { ApiClient, FhirIndexInfo } from "../api/client";
import { ApiError } from "../api/client";
import {
  type ApiWorkerLike,
  type FromApiWorker,
  RETRY_AFTER_MS,
  apiValidation,
  apiWorker,
} from "./api-validation";
import { patientProject, syntheticDefinitions } from "./synthetic-definitions";

/** The page and the worker in one thread: messages cross on the next microtask, as data. */
function inMemoryWorker(): ApiWorkerLike {
  const page: ApiWorkerLike = {
    onmessage: null,
    postMessage: (message) => {
      queueMicrotask(() => {
        handle(structuredClone(message));
      });
    },
  };
  const handle = apiWorker((message: FromApiWorker) => {
    queueMicrotask(() => {
      page.onmessage?.({ data: structuredClone(message) } as MessageEvent<FromApiWorker>);
    });
  });
  return page;
}

const info = (indexId: string): FhirIndexInfo => ({
  indexId,
  fhirVersion: "4.0.1",
  packages: [{ id: "hl7.fhir.r4.core", version: "4.0.1" }],
  issues: [],
});

function fakeApi(lookup: () => Promise<FhirIndexInfo>) {
  const synthetic = syntheticDefinitions();
  const fhirIndex = vi.fn(() => lookup());
  const fhirIndexFile = vi.fn((_p: string, _indexId: string, file: string) =>
    synthetic.fetch(file),
  );
  return { api: { fhirIndex, fhirIndexFile } as unknown as ApiClient, fhirIndex, fhirIndexFile };
}

describe("validation through the API (ADR-0030)", () => {
  it("checks the project against the index the API serves, fetched by the page for the worker", async () => {
    const { api, fhirIndex, fhirIndexFile } = fakeApi(() => Promise.resolve(info("idx-1")));
    const { validator } = apiValidation(inMemoryWorker(), api, "prj_a");
    const validation = await validator(patientProject());
    expect(validation.fhir).toEqual({ kind: "checked", fhirVersion: "4.0.1" });
    expect(fhirIndex).toHaveBeenCalledTimes(1);
    expect(fhirIndexFile).toHaveBeenCalledWith("prj_a", "idx-1", "index.json");
    expect(fhirIndexFile).toHaveBeenCalledWith("prj_a", "idx-1", "types/Patient.json");

    // The same packages: no new lookup, and the worker keeps the opened index.
    const calls = fhirIndexFile.mock.calls.length;
    await validator(patientProject());
    expect(fhirIndex).toHaveBeenCalledTimes(1);
    expect(fhirIndexFile.mock.calls.length).toBe(calls);
  });

  it("asks for the index again when the project's packages change", async () => {
    let id = 0;
    const { api, fhirIndex, fhirIndexFile } = fakeApi(() => {
      id += 1;
      return Promise.resolve(info(`idx-${String(id)}`));
    });
    const { validator } = apiValidation(inMemoryWorker(), api, "prj_a");
    await validator(patientProject());
    const project = patientProject();
    const changed = {
      ...project,
      project: { ...project.project, packages: [{ name: "example.ig", version: "1.0.0" }] },
    };
    expect((await validator(changed)).fhir.kind).toBe("checked");
    expect(fhirIndex).toHaveBeenCalledTimes(2);
    expect(fhirIndexFile).toHaveBeenCalledWith("prj_a", "idx-2", "index.json");
  });

  it("says why the definitions are unavailable, and asks the API again only after a while", async () => {
    let clock = 0;
    let fail = true;
    const { api, fhirIndex } = fakeApi(() =>
      fail
        ? Promise.reject(
            new ApiError({
              code: "fhir-packages-unavailable",
              status: 422,
              title: "The FHIR packages cannot be used",
              detail: "missing.ig#1.0.0: https://packages.fhir.org/missing.ig answered 404",
            }),
          )
        : Promise.resolve(info("idx-1")),
    );
    const { validator, definitions } = apiValidation(inMemoryWorker(), api, "prj_a", () => clock);
    expect((await validator(patientProject())).fhir).toEqual({
      kind: "unavailable",
      message: "missing.ig#1.0.0: https://packages.fhir.org/missing.ig answered 404",
    });
    expect(await definitions?.()).toEqual({
      message: "missing.ig#1.0.0: https://packages.fhir.org/missing.ig answered 404",
    });
    await validator(patientProject());
    expect(fhirIndex).toHaveBeenCalledTimes(1);
    fail = false;
    clock = RETRY_AFTER_MS;
    expect((await validator(patientProject())).fhir.kind).toBe("checked");
    expect(fhirIndex).toHaveBeenCalledTimes(2);
  });

  it("gives the page the same definitions, opened once per index", async () => {
    const { api, fhirIndexFile } = fakeApi(() => Promise.resolve(info("idx-1")));
    const { definitions } = apiValidation(inMemoryWorker(), api, "prj_a");
    const found = await definitions?.();
    expect(found !== undefined && "defs" in found && found.defs.resourceTypes()).toContain(
      "Patient",
    );
    await definitions?.();
    expect(fhirIndexFile.mock.calls.filter(([, , file]) => file === "index.json")).toHaveLength(1);
  });
});
