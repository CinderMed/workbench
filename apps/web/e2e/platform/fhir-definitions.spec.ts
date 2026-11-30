/**
 * #230 (ADR-0030): the API builds a project's FHIR definition index and serves it, so the signed-in
 * app runs the FHIR checks of `cindermed validate` in the production build. The first build
 * downloads hl7.fhir.r4.core from packages.fhir.org into the fhir-packages volume.
 */
import { expect, test } from "@playwright/test";
import { metastraFile, signIn } from "./helpers";

const run = `fhir${Date.now().toString(36)}`;

test("the signed-in app checks a project against the FHIR definitions the API serves", async ({
  browser,
}) => {
  const owner = await signIn(browser, "owner");
  const name = `Metastra FHIR ${run}`;
  await owner.locator('input[type="file"]').setInputFiles(metastraFile(name, run));
  await expect(owner.getByText(`metastra-${run}.json was imported.`)).toBeVisible();

  // The project's packages: the API builds the definitions on first use.
  await owner.getByRole("button", { name: `FHIR packages of ${name}` }).click();
  const panel = owner.getByRole("dialog", { name: "FHIR packages" });
  await expect(panel.getByText("No IG packages: only the core package.")).toBeVisible();
  await expect(panel.getByText(/^FHIR definitions ready, from 1 package/)).toBeVisible({
    timeout: 150_000,
  });
  await owner.keyboard.press("Escape");

  // The grid's checks run against them, in the validation worker.
  await owner.getByRole("button", { name: `Open ${name}` }).click();
  await expect(owner.getByRole("grid")).toBeVisible();
  await expect(
    owner.getByText("Checked against FHIR 4.0.1, as in cindermed validate."),
  ).toBeVisible({ timeout: 60_000 });
});
