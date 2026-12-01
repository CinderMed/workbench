import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import { FHIR_INDEX_DIR, fhirIndex } from "./vite-fhir-index";
import { LOCALHOST, localhostOnly } from "./vite-localhost";
import { devOidcAuthority } from "./vite-oidc";

export default defineConfig(({ command, mode }) => {
  // The development server signs in where the repository's .env points Keycloak (OIDC_ISSUER),
  // as Docker Compose does for the web image. The production build takes only VITE_ variables.
  // Vite reads VITE_ variables from the process after this function runs.
  if (command === "serve") {
    const authority = devOidcAuthority({
      ...loadEnv(mode, fileURLToPath(new URL("../..", import.meta.url)), ""),
      ...loadEnv(mode, fileURLToPath(new URL(".", import.meta.url))),
    });
    if (authority !== undefined) process.env["VITE_OIDC_AUTHORITY"] = authority;
  }
  return {
    plugins: [
      react(),
      localhostOnly(),
      fhirIndex(fileURLToPath(new URL(FHIR_INDEX_DIR, import.meta.url))),
    ],
    server: {
      host: LOCALHOST,
      port: 5173,
      strictPort: true,
      proxy: { "/api": "http://localhost:3000" },
    },
    preview: { host: LOCALHOST, port: 4173, strictPort: true },
  };
});
