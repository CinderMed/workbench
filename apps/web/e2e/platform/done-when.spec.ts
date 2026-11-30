/**
 * Module 4 done-when (v0.6.0): "login, project creation, members with roles, 409 conflict handled
 * in the UI, JSON import and export from the UI", end to end on the Docker Compose stack, with the
 * realm's test users (owner and mapper; password CINDERMED_DEV_PASSWORD, default cindermed-dev).
 * Names are unique per run, so the test also runs on a stack that already has data.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Browser, type Page, expect, test } from "@playwright/test";

const password = process.env["CINDERMED_DEV_PASSWORD"] ?? "cindermed-dev";
const run = Date.now().toString(36);
const root = resolve(import.meta.dirname, "../../../..");

/** Signs in through Keycloak's login page and waits for the projects. */
async function signIn(browser: Browser, user: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  await page.locator("#username").fill(user);
  await page.locator("#password").fill(password);
  await page.locator("#kc-login").click();
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible({ timeout: 60_000 });
  return page;
}

/** Metastra with a name and id of its own for this run. */
function metastraFile(name: string): string {
  const project = JSON.parse(
    readFileSync(join(root, "fixtures/fml-examples/metastra/project.json"), "utf8"),
  ) as { project: { id: string; name: string } };
  project.project = { ...project.project, id: `prj_e2e_${run}`, name };
  const dir = join(root, ".tmp/e2e-platform");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `metastra-${run}.json`);
  writeFileSync(file, JSON.stringify(project));
  return file;
}

/** Edits the Element of the grid's first row (line 2 is its group's header) and saves it. */
async function editFirstElement(page: Page, path: string) {
  const grid = page.getByRole("grid");
  const element = grid.locator('[role="row"][aria-rowindex="3"]').getByRole("gridcell").nth(4);
  await element.click();
  await page.keyboard.press("F2");
  const input = grid.getByRole("textbox", { name: "Element" });
  await input.fill(path);
  await input.press("Enter");
}

test("sign-in, a new project, import and export, members with roles, and a conflict", async ({
  browser,
}) => {
  // Sign in (A2), and a new project from the form (A1).
  const owner = await signIn(browser, "owner");
  const created = `Created ${run}`;
  await owner.getByRole("button", { name: "New project" }).click();
  const form = owner.getByRole("dialog", { name: "New project" });
  await form.getByLabel(/^Name/).fill(created);
  await form.getByLabel(/^Canonical base/).fill(`https://example.org/fhir/e2e-${run}`);
  await form.getByLabel(/^First table/).fill("Visits");
  await form.getByLabel(/^Its columns/).fill("patient_id;score");
  await form.getByRole("button", { name: "Create project" }).click();
  await expect(owner.getByText(`Project ${created} was created.`)).toBeVisible();
  await expect(owner.getByRole("table", { name: "Projects" }).getByText(created)).toBeVisible();

  // JSON import and export from the UI (H3).
  const imported = `Metastra ${run}`;
  await owner.locator('input[type="file"]').setInputFiles(metastraFile(imported));
  await expect(owner.getByText(`metastra-${run}.json was imported.`)).toBeVisible();
  const [download] = await Promise.all([
    owner.waitForEvent("download"),
    owner.getByRole("button", { name: `Export ${imported} as JSON` }).click(),
  ]);
  const exported = JSON.parse(readFileSync(await download.path(), "utf8")) as {
    project: { name: string };
    mappings: unknown[];
  };
  expect(exported.project.name).toBe(imported);
  expect(exported.mappings.length).toBeGreaterThan(5);

  // Members with roles (A2): the owner adds the mapper; the mapper sees the project as Mapper.
  const mapper = await signIn(browser, "mapper");
  await owner.getByRole("button", { name: `Members of ${imported}` }).click();
  const members = owner.getByRole("dialog", { name: "Members" });
  await members.getByLabel(/^Invite by email/).fill("mapper@cindermed.test");
  await members.getByLabel("Your role", { exact: true }).selectOption("mapper");
  await members.getByRole("button", { name: "Invite" }).click();
  await expect(members.getByText("mapper@cindermed.test is now a member.")).toBeVisible();
  await owner.keyboard.press("Escape");
  await mapper.reload();
  const line = mapper.getByRole("row").filter({ hasText: imported });
  await expect(line.getByText("Mapper")).toBeVisible({ timeout: 30_000 });

  // A 409 conflict handled in the UI (A3): both open the grid; the owner saves first.
  await owner.getByRole("button", { name: `Open ${imported}` }).click();
  await mapper.getByRole("button", { name: `Open ${imported}` }).click();
  await expect(owner.getByRole("grid")).toBeVisible({ timeout: 60_000 });
  await expect(mapper.getByRole("grid")).toBeVisible({ timeout: 60_000 });
  await editFirstElement(owner, "note.text");
  await expect(owner.getByRole("grid").getByText("note.text")).toBeVisible();
  await editFirstElement(mapper, "identifier.value");
  const conflict = mapper.getByRole("dialog", { name: "Changed by someone else" });
  await expect(conflict).toBeVisible();
  await expect(conflict.getByText('"note.text"')).toBeVisible();
  await expect(conflict.getByText('"identifier.value"')).toBeVisible();
  await conflict.getByRole("button", { name: "Keep mine" }).click();
  await expect(mapper.getByRole("grid").getByText("identifier.value")).toBeVisible();

  // The owner sees the mapper's version after reopening the project.
  await owner.reload();
  await expect(owner.getByRole("grid").getByText("identifier.value")).toBeVisible({
    timeout: 60_000,
  });
});
