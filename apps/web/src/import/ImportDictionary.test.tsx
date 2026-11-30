import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type ProjectFile, type Source, applyChanges } from "@cindermed/model";
import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import metastra from "../../../../fixtures/fml-examples/metastra/project.json";
import motu from "../../../../fixtures/fml-examples/motu/project.json";
import { createI18n } from "../i18n";
import type { StoreChange, StoreResult } from "../storage/project-store";
import { SourcePanel } from "./SourcePanel";

afterEach(cleanup);

/** Whole flows through the UI: slower than the default under the parallel suite. */
const SLOW = 60_000;

const workbook = readFileSync(
  resolve(import.meta.dirname, "../../../../fixtures/excel/Dictionary_METASTRA_FHIR_Last.xlsx"),
);

function renderPanel(project: ProjectFile) {
  let n = 0;
  const apply = vi.fn((changes: readonly StoreChange[]): Promise<StoreResult> => {
    const result = applyChanges(project, changes);
    return Promise.resolve(
      result.ok ? { ok: true, project: result.project, versions: new Map() } : result,
    );
  });
  const store = { apply, newId: (kind: string) => `${kind}_${String((n += 1)).padStart(6, "0")}` };
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <SourcePanel
          project={project}
          versions={new Map()}
          store={store}
          onLoaded={vi.fn()}
          canEdit
        />
      </MantineProvider>
    </I18nextProvider>,
  );
  return apply;
}

const created = (apply: ReturnType<typeof renderPanel>): Source => {
  const change = apply.mock.calls[0]?.[0]?.[0];
  if (change?.op !== "create" || change.kind !== "source") throw new Error("no table created");
  return change.value;
};

async function openWorkbook() {
  await userEvent.click(screen.getByRole("button", { name: "Import a data file" }));
  const dialog = await screen.findByRole("dialog", { name: "Import a data file" });
  const input = dialog.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  await userEvent.upload(input, new File([workbook], "Dictionary_METASTRA_FHIR_Last.xlsx"));
  await within(dialog).findByLabelText("Sheet");
  return dialog;
}

/** Fixes every warning the review offers a fix for. */
async function fixAll(dialog: HTMLElement) {
  for (const select of within(dialog).queryAllByLabelText<HTMLSelectElement>(/^Type (of|for) /))
    if (select.value === "") await userEvent.selectOptions(select, "string");
  const separator = within(dialog).queryByLabelText("Separator of multiple choices");
  if (separator !== null) await userEvent.selectOptions(separator, ",");
  for (;;) {
    const [button] = within(dialog).queryAllByRole("button", { name: "Use the label as the code" });
    if (button === undefined) break;
    await userEvent.click(button);
  }
}

describe("the dictionary import (B3, module 5 done-when)", () => {
  it(
    "imports the Metastra FirstOverview: 100 variables, 11 sections, fixable warnings",
    async () => {
      const apply = renderPanel(motu as unknown as ProjectFile);
      const dialog = await openWorkbook();
      await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));

      await userEvent.click(within(dialog).getByText("Dictionary (one row per variable)"));
      const headerRow = within(dialog).getByLabelText("Header row");
      await userEvent.clear(headerRow);
      await userEvent.type(headerRow, "2");
      await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));

      // Column roles, proposed from the headers.
      expect(
        within(dialog).getByLabelText<HTMLSelectElement>("Role of column C · Variable").value,
      ).toBe("name");
      expect(
        within(dialog).getByLabelText<HTMLSelectElement>("Role of column F · REDCap code").value,
      ).toBe("valueCode");
      expect(
        within(dialog).getByLabelText<HTMLSelectElement>("Role of column G · Resource").value,
      ).toBe("ignore");
      const rolesTable = within(dialog).getByRole("table", {
        name: "Column roles and rows of the dictionary",
      });
      expect(rolesTable.querySelector('[data-kind="section"]')?.textContent).toContain(
        "Demographic data",
      );
      await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));

      // The result and its warnings.
      expect(within(dialog).getByText("100 variables")).toBeTruthy();
      expect(within(dialog).getByText("11 sections")).toBeTruthy();
      expect(
        within(dialog).getByText(
          "quest_kps (row 157): spaces removed from the name; the original stays as its alias in the data.",
        ),
      ).toBeTruthy();
      expect(
        within(dialog).getByText(
          "patient_gender: some values have no code. Use the label as the code?",
        ),
      ).toBeTruthy();
      expect(within(dialog).getByText(/^5 multiple-choice variables/)).toBeTruthy();
      expect(
        within(dialog).getByLabelText<HTMLSelectElement>("Type for list, single choice").value,
      ).toBe("categorical");
      const confirm = within(dialog).getByRole<HTMLButtonElement>("button", {
        name: "Create the table",
      });
      expect(confirm.disabled).toBe(true);

      await fixAll(dialog);
      await waitFor(() => {
        expect(confirm.disabled).toBe(false);
      });
      await userEvent.click(confirm);
      expect(
        await screen.findByText("Table FirstOverview was created from the file."),
      ).toBeTruthy();
      const source = created(apply);
      expect(source.columns).toHaveLength(100);
      expect(source.sections).toHaveLength(11);
      expect(source.import).toMatchObject({
        fileKind: "dictionary",
        sheet: "FirstOverview",
        headerRow: 2,
      });
      expect(source.columns.find((c) => c.name === "patient_gender")).toMatchObject({
        allowedValues: [
          { code: "Female", label: "Female" },
          { code: "Male", label: "Male" },
        ],
      });
    },
    SLOW,
  );

  it(
    "reuses the import profile of another sheet",
    async () => {
      const apply = renderPanel(metastra as unknown as ProjectFile);
      const dialog = await openWorkbook();
      await userEvent.selectOptions(within(dialog).getByLabelText("Sheet"), "LastOverview");
      await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));
      await userEvent.selectOptions(
        within(dialog).getByLabelText("Reuse the settings of"),
        "FirstOverview",
      );
      // The profile's header row is FirstOverview's; this sheet has its header on row 1.
      const headerRow = within(dialog).getByLabelText<HTMLInputElement>("Header row");
      expect(headerRow.value).toBe("2");
      await userEvent.clear(headerRow);
      await userEvent.type(headerRow, "1");
      await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));
      // The roles follow the headers, not the letters.
      expect(
        within(dialog).getByLabelText<HTMLSelectElement>("Role of column B · Variable").value,
      ).toBe("name");
      expect(
        within(dialog).getByLabelText<HTMLSelectElement>("Role of column E · REDCap code").value,
      ).toBe("valueCode");
      await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));
      await fixAll(dialog);
      const confirm = within(dialog).getByRole<HTMLButtonElement>("button", {
        name: "Create the table",
      });
      await waitFor(() => {
        expect(confirm.disabled).toBe(false);
      });
      await userEvent.click(confirm);
      expect(await screen.findByText("Table LastOverview was created from the file.")).toBeTruthy();
      const source = created(apply);
      expect(source.import).toMatchObject({
        fileKind: "dictionary",
        sheet: "LastOverview",
        typeRules: { "list, single choice": "categorical" },
      });
      expect(source.columns.length).toBeGreaterThan(10);
    },
    SLOW,
  );
});
