/**
 * The end-to-end test of the specification's "Tests" table (#279), on the Docker Compose stack:
 * login, a new project, the Metastra dictionary imported, three rows mapped, the FML exported.
 * Then the module 9 done-when (v1.0.0): the complete FirstOverview (100 variables mapped, excluded
 * or not mappable; fixtures/fml-examples/metastra-full) is exported without errors.
 * Names are unique per run, so the tests also run on a stack that already has data.
 */
import { readFileSync } from "node:fs";
import { type Download, type Locator, type Page, expect, test } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { metastraFile, repoFile, signIn } from "./helpers";

const run = `acc${Date.now().toString(36)}`;

/** The first build of the FHIR definitions downloads the core package: allow for it. */
const CHECKED = { timeout: 180_000 };
const ROLE = 3;
const ELEMENT = 4;

/** The files of a downloaded zip, as text. */
async function unzipped(download: Download): Promise<Map<string, string>> {
  const entries = unzipSync(readFileSync(await download.path()));
  return new Map(Object.entries(entries).map(([name, bytes]) => [name, strFromU8(bytes)]));
}

/** The grid line of a column that has no row yet. */
function emptyLine(page: Page, column: string): Locator {
  return page
    .getByRole("grid")
    .getByRole("row")
    .filter({ has: page.getByRole("gridcell", { name: column, exact: true }) });
}

/** Maps a column: the role (Enter, choose, Enter), then the element (F2, type, Enter). */
async function mapColumn(page: Page, column: string, role: string, path: string) {
  const grid = page.getByRole("grid");
  await emptyLine(page, column).getByRole("gridcell").nth(ROLE).click();
  await page.keyboard.press("Enter");
  await grid.getByRole("combobox", { name: "Role" }).selectOption({ label: role });
  await page.keyboard.press("Enter");
  await expect(emptyLine(page, column).getByRole("gridcell").nth(ROLE)).toHaveText(role);
  await emptyLine(page, column).getByRole("gridcell").nth(ELEMENT).click();
  await page.keyboard.press("F2");
  const input = grid.getByRole("textbox", { name: "Element" });
  await input.fill(path);
  await input.press("Enter");
  await expect(emptyLine(page, column).getByRole("gridcell").nth(ELEMENT)).toHaveText(path);
}

/** Adds a role of the FirstOverview table from the Roles tab. */
async function addRole(page: Page, resourceType: string, label: string) {
  await page.getByRole("button", { name: "Add role" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: /Resource type/ }).fill(resourceType);
  await dialog.getByRole("option", { name: resourceType, exact: true }).click();
  await dialog.getByLabel("Label", { exact: true }).fill(label);
  await dialog.getByLabel("Table", { exact: true }).selectOption({ label: "FirstOverview" });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
}

/** The Export tab: the server's validation finds no errors, and the FML passes the grammar. */
async function checkAndVerify(page: Page) {
  await page.getByRole("tab", { name: "Export" }).click();
  const summary = page.getByTestId("export-summary");
  await expect(summary.getByText("0 errors", { exact: true })).toBeVisible(CHECKED);
  await expect(summary).toContainText("Checked against FHIR 4.0.1");
  await page.getByRole("button", { name: "Verify FML" }).click();
  await expect(page.getByText(/^The FML of version .+ passes the grammar check$/)).toBeVisible(
    CHECKED,
  );
}

async function downloadFml(page: Page): Promise<Map<string, string>> {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download FML package" }).click(),
  ]);
  return unzipped(download);
}

test("login, a new project, the Metastra dictionary, three rows mapped and the FML exported", async ({
  browser,
}) => {
  test.setTimeout(420_000);

  // Login and a new project.
  const owner = await signIn(browser, "owner");
  const name = `Acceptance ${run}`;
  await owner.getByRole("button", { name: "New project" }).click();
  const form = owner.getByRole("dialog", { name: "New project" });
  await form.getByLabel(/^Name/).fill(name);
  await form.getByLabel(/^Canonical base/).fill(`https://example.org/fhir/${run}`);
  await form.getByLabel(/^First table/).fill("Visits");
  await form.getByLabel(/^Its columns/).fill("patient_id");
  await form.getByRole("button", { name: "Create project" }).click();
  await expect(owner.getByText(`Project ${name} was created.`)).toBeVisible();
  await owner.getByRole("button", { name: `Open ${name}` }).click();

  // The Metastra dictionary, sheet FirstOverview, read in the browser.
  await owner.getByRole("tab", { name: "Source" }).click();
  await owner.getByRole("button", { name: "Import a data file" }).click();
  const wizard = owner.getByRole("dialog", { name: "Import a data file" });
  await wizard
    .locator('input[type="file"]')
    .setInputFiles(repoFile("fixtures/excel/Dictionary_METASTRA_FHIR_Last.xlsx"));
  await expect(wizard.getByLabel("Sheet")).toHaveValue("FirstOverview");
  await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.getByText("Dictionary (one row per variable)").click();
  await wizard.getByLabel("Header row").fill("2");
  await wizard.getByRole("button", { name: "Next" }).click();
  await expect(wizard.getByLabel("Role of column C · Variable")).toHaveValue("name");
  await wizard.getByRole("button", { name: "Next" }).click();
  await expect(wizard.getByText("100 variables")).toBeVisible();
  await expect(wizard.getByText("11 sections")).toBeVisible();
  // Every warning fixed as the review proposes.
  // A fixed type warning leaves the list, so the selects are read again after each choice.
  const typeSelects = wizard.getByLabel(/^Type (of|for) /);
  for (;;) {
    let empty: Locator | undefined;
    for (const select of await typeSelects.all())
      if ((await select.inputValue()) === "") {
        empty = select;
        break;
      }
    if (empty === undefined) break;
    await empty.selectOption("string");
  }
  const separator = wizard.getByLabel("Separator of multiple choices");
  if ((await separator.count()) > 0) await separator.selectOption(",");
  const useLabel = wizard.getByRole("button", { name: "Use the label as the code" });
  while ((await useLabel.count()) > 0) await useLabel.first().click();
  await wizard.getByRole("button", { name: "Create the table" }).click();
  await expect(owner.getByText("Table FirstOverview was created from the file.")).toBeVisible();

  // Its row key, from which the roles' ids are made.
  await owner.getByRole("button", { name: "Actions on table FirstOverview" }).click();
  await owner.getByRole("menuitem", { name: "Properties" }).click();
  const table = owner.getByRole("dialog", { name: "Table FirstOverview" });
  await table.getByLabel("Row key: patient_id", { exact: true }).check();
  await table.getByRole("button", { name: "Save" }).click();
  await expect(owner.getByText("Table FirstOverview was saved.")).toBeVisible();

  // The grid checks the project against the FHIR definitions the API builds; with them the role
  // editor offers the resource types of FHIR 4.0.1.
  await owner.getByRole("tab", { name: /Grid/ }).click();
  await expect(
    owner.getByText("Checked against FHIR 4.0.1, as in cindermed validate."),
  ).toBeVisible(CHECKED);

  // Two roles; the Encounter gets the Patient as its context and its subject reference.
  await owner.getByRole("tab", { name: /Roles/ }).click();
  await addRole(owner, "Patient", "patient");
  await addRole(owner, "Encounter", "first visit");

  // Three rows in the grid.
  await owner.getByRole("tab", { name: /Grid/ }).click();
  // The table switcher's radios are hidden behind their labels: click the label, as a user does.
  const tableRadio = await owner.getByRole("radio", { name: "FirstOverview" }).getAttribute("id");
  await owner.locator(`label[for="${tableRadio ?? ""}"]`).click();
  await expect(owner.getByRole("radio", { name: "FirstOverview" })).toBeChecked();
  // The grid groups the lines by section and draws only those in view: the Section filter
  // brings each column's line in.
  const section = owner.getByLabel("Section", { exact: true });
  await section.selectOption({ label: "No section" });
  await mapColumn(owner, "patient_id", "Patient[0] · patient", "identifier.value");
  await mapColumn(owner, "encounter_fo", "Encounter[0] · first visit", "period.start");
  await section.selectOption({ label: "Demographic data" });
  await mapColumn(owner, "patient_birthdate", "Patient[0] · patient", "birthDate");

  // The export: no errors, the FML verified, the package downloaded.
  await checkAndVerify(owner);
  const files = await downloadFml(owner);
  const map = files.get("FirstOverview.map") ?? "";
  for (const element of ["identifier", "birthDate", "period", "subject"])
    expect(map).toContain(element);
  expect(files.has("manifest.json")).toBe(true);
  expect(files.has("normalization-FirstOverview.json")).toBe(true);
});

test("module 9 done-when: the complete FirstOverview is exported without errors", async ({
  browser,
}) => {
  test.setTimeout(420_000);
  const owner = await signIn(browser, "owner");
  const name = `FirstOverview ${run}`;
  await owner.locator('input[type="file"]').setInputFiles(metastraFile(name, run, "metastra-full"));
  await expect(owner.getByText(`metastra-full-${run}.json was imported.`)).toBeVisible();
  await owner.getByRole("button", { name: `Open ${name}` }).click();
  await owner.getByRole("tab", { name: "Source" }).click();
  await expect(
    owner.getByRole("table", { name: "Source tables" }).getByRole("row", { name: /FirstOverview/ }),
  ).toContainText("100");

  await checkAndVerify(owner);
  const files = await downloadFml(owner);
  const manifest = JSON.parse(files.get("manifest.json") ?? "{}") as {
    tables?: { creates?: unknown[] }[];
    conceptMaps?: unknown[];
  };
  // Every role of the fixture is created by the map, with its 20 value maps.
  expect(manifest.tables?.[0]?.creates).toHaveLength(36);
  expect(manifest.conceptMaps).toHaveLength(20);
  expect(files.get("FirstOverview.map")).toContain("group FirstOverview");
});
