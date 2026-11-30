/**
 * B1, B2 (ADR-0031): a data file imported as a new table in the signed-in app, read in the browser;
 * the API receives the table's structure only.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { metastraFile, signIn } from "./helpers";

const run = `imp${Date.now().toString(36)}`;
const root = resolve(import.meta.dirname, "../../../..");

test("a CSV file becomes a new table, without its values", async ({ browser }) => {
  const owner = await signIn(browser, "owner");
  const name = `Metastra import ${run}`;
  await owner.locator('input[type="file"]').setInputFiles(metastraFile(name, run));
  await expect(owner.getByText(`metastra-${run}.json was imported.`)).toBeVisible();
  await owner.getByRole("button", { name: `Open ${name}` }).click();
  await owner.getByRole("tab", { name: "Source" }).click();

  const dir = join(root, ".tmp/e2e-platform");
  mkdirSync(dir, { recursive: true });
  const csv = join(dir, `visits-${run}.csv`);
  writeFileSync(csv, "visit_id;visit date;weight\nSYNTH1;25/03/2023;70,5\nSYNTH2;26/03/2023;80\n");

  await owner.getByRole("button", { name: "Import a data file" }).click();
  const dialog = owner.getByRole("dialog", { name: "Import a data file" });
  await dialog.locator('input[type="file"]').setInputFiles(csv);
  await dialog.getByRole("button", { name: "Next" }).click();
  await expect(dialog.getByText(/^3 columns, 2 rows read/)).toBeVisible();
  await dialog.getByRole("button", { name: "Next" }).click();
  await expect(dialog.getByLabel("Type of column B")).toHaveValue("date");
  await dialog.getByRole("button", { name: "Create the table" }).click();

  await expect(owner.getByText(`Table visits-${run} was created from the file.`)).toBeVisible();
  const row = owner
    .getByRole("table", { name: "Source tables" })
    .getByRole("row", { name: new RegExp(`visits-${run}`) });
  await expect(row).toContainText("3");
  await expect(row).toContainText(`visits-${run}.csv`);

  // The API holds the structure only.
  const exported = await owner.evaluate(async (projectName) => {
    const list = (await (await fetch("/api/projects", { headers: auth() })).json()) as {
      id: string;
      name: string;
    }[];
    const id = list.find((p) => p.name === projectName)?.id ?? "";
    return (await fetch(`/api/projects/${id}/file`, { headers: auth() })).text();
    function auth(): Record<string, string> {
      const key = Object.keys(sessionStorage).find((k) => k.startsWith("oidc.user:")) ?? "";
      const user = JSON.parse(sessionStorage.getItem(key) ?? "{}") as { access_token?: string };
      return { authorization: `Bearer ${user.access_token ?? ""}` };
    }
  }, name);
  expect(exported).toContain(`visits-${run}`);
  expect(exported).not.toContain("SYNTH1");
  expect(exported).not.toContain("70,5");
});
