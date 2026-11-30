/**
 * Validation off the main thread in the signed-in app (ADR-0030): `apiWorker` with the project's
 * definition index, whose files the page fetches from the API.
 */
import { type ToApiWorker, apiWorker } from "./api-validation";

const handle = apiWorker((message) => {
  self.postMessage(message);
});

self.onmessage = (event: MessageEvent<ToApiWorker>) => {
  handle(event.data);
};
