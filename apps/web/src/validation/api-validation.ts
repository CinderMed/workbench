/**
 * Validation in the signed-in app (ADR-0030): the API serves each project's FHIR definition index
 * (`GET /projects/{p}/fhir-defs`), and the page and the validation worker read it through the
 * API client. The worker never holds the access token: it asks the page for each index file it
 * needs, and the page fetches it with the user's session.
 */
import type { ApiClient, FhirIndexInfo } from "../api/client";
import type { BrowserDefinitions } from "./index-fetch";
import { type Validator, type WorkerLike, workerValidator } from "./use-validation";
import {
  type IndexChoice,
  type ValidationAnswer,
  type ValidationRequest,
  validationQueue,
} from "./validation-queue";
import { openDefinitions, validateAll } from "./validate";

/** The validator and definitions of one project. */
export interface ProjectValidation {
  readonly validator: Validator;
  readonly definitions?: () => Promise<BrowserDefinitions>;
}

/** Gives the validation of a project opened in the signed-in app. */
export type ValidationFor = (api: ApiClient, projectId: string) => ProjectValidation;

/** The worker asks the page for a file of an index. */
export interface FileRequest {
  readonly fetch: number;
  readonly indexId: string;
  readonly file: string;
}

/** The page answers a file request. */
export type FileAnswer =
  | { readonly fetched: number; readonly text: string }
  | { readonly fetched: number; readonly error: string };

export type FromApiWorker = ValidationAnswer | FileRequest;
export type ToApiWorker = ValidationRequest | FileAnswer;

/** The subset of `Worker` used here. */
export interface ApiWorkerLike {
  onmessage: ((event: MessageEvent<FromApiWorker>) => void) | null;
  postMessage(message: ToApiWorker): void;
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** How long a failed index lookup is kept before the API is asked again. */
export const RETRY_AFTER_MS = 30_000;

/**
 * The validation of a project through the API. The project's index is looked up again when its
 * FHIR version or packages change; a failure is kept for {@link RETRY_AFTER_MS}, so edits do not
 * ask the API to build a broken package list again on every keystroke.
 */
export function apiValidation(
  worker: ApiWorkerLike,
  api: ApiClient,
  projectId: string,
  now: () => number = Date.now,
): ProjectValidation {
  let looked: { key: string; info: Promise<FhirIndexInfo>; failedAt?: number } | undefined;
  const indexOf = (key: string): Promise<FhirIndexInfo> => {
    const failedAt = looked?.failedAt;
    const stale = failedAt !== undefined && now() - failedAt >= RETRY_AFTER_MS;
    if (looked?.key !== key || stale) {
      const current: { key: string; info: Promise<FhirIndexInfo>; failedAt?: number } = {
        key,
        info: api.fhirIndex(projectId),
      };
      current.info.catch(() => {
        current.failedAt = now();
      });
      looked = current;
    }
    return looked.info;
  };
  const keyOf = (project: { project: { fhirVersion: string; packages?: unknown } }) =>
    JSON.stringify([project.project.fhirVersion, project.project.packages ?? []]);

  const fetchFile = (indexId: string) => (file: string) =>
    api.fhirIndexFile(projectId, indexId, file);

  // Answers go to the validator; file requests are fetched here, with the user's session.
  const answers: { onmessage: ((event: MessageEvent<ValidationAnswer>) => void) | null } = {
    onmessage: null,
  };
  worker.onmessage = (event) => {
    const message = event.data;
    if ("fetch" in message) {
      fetchFile(message.indexId)(message.file).then(
        (text) => {
          worker.postMessage({ fetched: message.fetch, text });
        },
        (error: unknown) => {
          worker.postMessage({ fetched: message.fetch, error: reason(error) });
        },
      );
      return;
    }
    answers.onmessage?.(event as MessageEvent<ValidationAnswer>);
  };
  const forwarding: WorkerLike = {
    get onmessage() {
      return answers.onmessage;
    },
    set onmessage(handler) {
      answers.onmessage = handler;
    },
    postMessage: (message) => {
      worker.postMessage(message as ValidationRequest);
    },
  };
  const validator = workerValidator(forwarding, (project) =>
    indexOf(keyOf(project)).then(
      (info): IndexChoice => ({ indexId: info.indexId }),
      (error: unknown): IndexChoice => ({ message: reason(error) }),
    ),
  );

  // The page's definitions (path picker): the index of the latest lookup, opened once per id.
  let page: { indexId: string; found: Promise<BrowserDefinitions> } | undefined;
  const definitions = async (): Promise<BrowserDefinitions> => {
    let info: FhirIndexInfo;
    try {
      info = await (looked?.info ?? indexOf(""));
    } catch (error) {
      return { message: reason(error) };
    }
    if (page?.indexId !== info.indexId) {
      const fetch = fetchFile(info.indexId);
      const current = {
        indexId: info.indexId,
        found: openDefinitions(fetch).then((found): BrowserDefinitions =>
          "defs" in found ? { defs: found.defs, fetch } : found,
        ),
      };
      page = current;
      // A failed opening is not kept: the next call tries again.
      void current.found.then((found) => {
        if ("message" in found && page === current) page = undefined;
      });
    }
    return page.found;
  };

  return { validator, definitions };
}

/**
 * The worker side: file requests to the page, matched to their answers. `post` sends to the
 * page; `take` receives the page's answers.
 */
export function pageFiles(post: (request: FileRequest) => void): {
  readonly fetch: (indexId: string) => (file: string) => Promise<string>;
  readonly take: (answer: FileAnswer) => void;
} {
  let next = 0;
  const waiting = new Map<
    number,
    { resolve: (text: string) => void; reject: (e: Error) => void }
  >();
  return {
    fetch: (indexId) => (file) =>
      new Promise((resolve, reject) => {
        next += 1;
        waiting.set(next, { resolve, reject });
        post({ fetch: next, indexId, file });
      }),
    take: (answer) => {
      const pending = waiting.get(answer.fetched);
      if (pending === undefined) return;
      waiting.delete(answer.fetched);
      if ("text" in answer) pending.resolve(answer.text);
      else pending.reject(new Error(answer.error));
    },
  };
}

/**
 * The worker's handler of the page's messages: validation requests go to `validationQueue`,
 * whose index files are asked of the page (`pageFiles`); file answers end those requests.
 */
export function apiWorker(post: (message: FromApiWorker) => void): (message: ToApiWorker) => void {
  const files = pageFiles(post);
  const none = "the project's FHIR definition index was not named";
  const take = validationQueue({
    open: (indexId) =>
      indexId === undefined
        ? Promise.resolve({ message: none })
        : openDefinitions(files.fetch(indexId)),
    validate: validateAll,
    fetch: (indexId) =>
      indexId === undefined ? () => Promise.reject(new Error(none)) : files.fetch(indexId),
    post,
  });
  return (message) => {
    if ("fetched" in message) files.take(message);
    else take(message);
  };
}
