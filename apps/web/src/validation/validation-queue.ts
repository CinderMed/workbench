/**
 * The validation worker's logic, without the Worker (tested on its own). Requests come as
 * `{ run, project }`; every run answers `{ run, validation }` or `{ run, error }`, never nothing.
 * Only the newest waiting request runs next: while a run is in progress, a newer request replaces
 * the one waiting, so fast edits never build a queue (the page drops older answers anyway).
 * The definitions are opened once; a failed opening is not kept, so a later run tries again (for
 * example after `cindermed fhir-index` was run). In the signed-in app each request names the
 * project's index (ADR-0030): a request for another index opens that one instead.
 */
import type { FhirDefinitions, IndexFetch } from "@cindermed/fhir-defs";
import type { ProjectFile } from "@cindermed/model";
import type { Validation } from "./validate";

/** Which definition index a request is checked against, or why there is none (ADR-0030). */
export type IndexChoice = { readonly indexId: string } | { readonly message: string };

export interface ValidationRequest {
  readonly run: number;
  readonly project: ProjectFile;
  /** Absent: the worker's one index (local mode, ADR-0021). */
  readonly index?: IndexChoice;
}

export type ValidationAnswer =
  | { readonly run: number; readonly validation: Validation }
  | { readonly run: number; readonly error: string };

type Definitions = { readonly defs: FhirDefinitions } | { readonly message: string };

export interface QueueDependencies {
  /** Opens an index: the one named, or the worker's one index when `indexId` is undefined. */
  readonly open: (indexId: string | undefined) => Promise<Definitions>;
  readonly validate: (
    project: ProjectFile,
    definitions:
      { readonly defs: FhirDefinitions; readonly fetch: IndexFetch } | { readonly message: string },
  ) => Promise<Validation>;
  /** Reads a file of an index, named as in `open`. */
  readonly fetch: (indexId: string | undefined) => IndexFetch;
  readonly post: (answer: ValidationAnswer) => void;
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Returns the function that takes each request. */
export function validationQueue(deps: QueueDependencies): (request: ValidationRequest) => void {
  let opened:
    { readonly indexId: string | undefined; readonly defs: Promise<Definitions> } | undefined;
  let waiting: ValidationRequest | undefined;
  let running = false;

  const definitions = async (indexId: string | undefined): Promise<Definitions> => {
    const current =
      opened?.indexId === indexId && opened !== undefined
        ? opened
        : { indexId, defs: deps.open(indexId) };
    opened = current;
    try {
      const result = await current.defs;
      if ("message" in result && opened === current) opened = undefined; // Try again next run.
      return result;
    } catch (error) {
      if (opened === current) opened = undefined;
      throw error;
    }
  };

  const runOne = async ({ run, project, index }: ValidationRequest): Promise<void> => {
    try {
      if (index !== undefined && "message" in index) {
        deps.post({ run, validation: await deps.validate(project, index) });
        return;
      }
      const indexId = index?.indexId;
      const found = await definitions(indexId);
      const validation = await deps.validate(
        project,
        "defs" in found ? { defs: found.defs, fetch: deps.fetch(indexId) } : found,
      );
      deps.post({ run, validation });
    } catch (error) {
      deps.post({ run, error: reason(error) });
    }
  };

  const drain = async (): Promise<void> => {
    running = true;
    while (waiting !== undefined) {
      const next = waiting;
      waiting = undefined;
      await runOne(next);
    }
    running = false;
  };

  return (request) => {
    waiting = request; // A newer request replaces the one waiting.
    if (!running) void drain();
  };
}
