/**
 * Shared steps of the platform E2E tests, on the Docker Compose stack with the realm's test users
 * (password CINDERMED_DEV_PASSWORD, default cindermed-dev).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Browser, type Page, expect } from "@playwright/test";

const password = process.env["CINDERMED_DEV_PASSWORD"] ?? "cindermed-dev";
const root = resolve(import.meta.dirname, "../../../..");

/** Signs in through Keycloak's login page and waits for the projects. */
export async function signIn(browser: Browser, user: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  await page.locator("#username").fill(user);
  await page.locator("#password").fill(password);
  await page.locator("#kc-login").click();
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible({ timeout: 60_000 });
  return page;
}

/**
 * A fixture project (Metastra by default) with a name and an id of its own (`prj_e2e_<suffix>`),
 * written to `.tmp/` as `<folder>-<suffix>.json`.
 */
export function metastraFile(name: string, suffix: string, folder = "metastra"): string {
  const project = JSON.parse(
    readFileSync(join(root, `fixtures/fml-examples/${folder}/project.json`), "utf8"),
  ) as { project: { id: string; name: string } };
  project.project = { ...project.project, id: `prj_e2e_${suffix}`, name };
  const dir = join(root, ".tmp/e2e-platform");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${folder}-${suffix}.json`);
  writeFileSync(file, JSON.stringify(project));
  return file;
}

/** The path of a file of the repository, from its root. */
export const repoFile = (path: string): string => join(root, path);
