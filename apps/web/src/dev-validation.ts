/**
 * The development server's validation for the signed-in app (VITE_APP_MODE=api): the Web Worker
 * with the FHIR definitions of `apps/web/.fhir-index` (ADR-0021). Imported only under
 * import.meta.env.DEV, so the production build leaves it out (production-build.test.ts).
 */
import { browserDefinitions } from "./validation/index-fetch";
import { workerValidator } from "./validation/use-validation";

export function devValidation() {
  return {
    validator: workerValidator(
      new Worker(new URL("./validation/validation.worker.ts", import.meta.url), { type: "module" }),
    ),
    definitions: browserDefinitions(),
  };
}
