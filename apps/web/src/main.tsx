import "@mantine/core/styles.css";
import { MantineProvider } from "@mantine/core";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { theme } from "./theme";
import { App } from "./App";
import { createAuthClient } from "./auth";
import { readWebConfig } from "./config";
import { createI18n } from "./i18n";
import { type ValidationFor, apiValidation } from "./validation/api-validation";

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");

// Local mode (ADR-0021) only in the Vite dev server, which is bound to localhost. Vite replaces
// import.meta.env.DEV with false in the production build, so the local mode is not in the bundle
// (src/production-build.test.ts checks it). In development, VITE_APP_MODE=api starts the
// signed-in app on the API instead (module 4); the local mode stays the default.
if (import.meta.env.DEV && import.meta.env["VITE_APP_MODE"] !== "api") {
  void import("./local/start").then(({ startLocalMode }) => {
    startLocalMode(root);
  });
} else {
  const auth = createAuthClient(readWebConfig(import.meta.env), window.location.origin);
  const replaceUrl = (url: string) => {
    window.history.replaceState(null, "", url);
  };
  // The project's FHIR definitions come from the API (ADR-0030), read by one validation worker.
  // The project open last takes the worker's answers; run numbers are unique across projects.
  let worker: Worker | undefined;
  const validation: ValidationFor = (api, projectId) => {
    worker ??= new Worker(new URL("./validation/api-validation.worker.ts", import.meta.url), {
      type: "module",
    });
    return apiValidation(worker, api, projectId);
  };
  createRoot(root).render(
    <StrictMode>
      <I18nextProvider i18n={createI18n()}>
        <MantineProvider theme={theme} defaultColorScheme="auto">
          <App
            auth={auth}
            location={window.location}
            replaceUrl={replaceUrl}
            validation={validation}
          />
        </MantineProvider>
      </I18nextProvider>
    </StrictMode>,
  );
}
