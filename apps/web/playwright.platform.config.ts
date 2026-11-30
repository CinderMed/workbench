import { defineConfig, devices } from "@playwright/test";

/**
 * E2E test of the platform (module 4 done-when): the Docker Compose stack as it runs, web app,
 * API, PostgreSQL and Keycloak with the realm's test users. Start the stack first
 * (`docker compose up --build --wait`); `E2E_PLATFORM_URL` overrides the web app's address.
 * Chromium only. Outputs go to .tmp/ (git-ignored).
 */
export default defineConfig({
  testDir: "e2e/platform",
  outputDir: "../../.tmp/e2e-platform/results",
  reporter: [["list"], ["html", { outputFolder: "../../.tmp/e2e-platform/report", open: "never" }]],
  timeout: 180_000,
  retries: 0,
  use: {
    baseURL: process.env["E2E_PLATFORM_URL"] ?? "http://localhost:8080",
    trace: "retain-on-failure",
    acceptDownloads: true,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
