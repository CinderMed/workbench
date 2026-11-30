import { type ProjectFile, type Source, applyChanges } from "@cindermed/model";
import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { strToU8, zipSync } from "fflate";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import motu from "../../../../fixtures/fml-examples/motu/project.json";
import { createI18n } from "../i18n";
import type { StoreChange, StoreResult } from "../storage/project-store";
import { SourcePanel } from "./SourcePanel";

afterEach(cleanup);

/** Whole flows through the UI: slower than the default under the parallel suite. */
const SLOW = 60_000;

const project = motu as unknown as ProjectFile;

/** A store that applies changes in memory, as the API would. */
function memoryStore() {
  let n = 0;
  const apply = vi.fn((changes: readonly StoreChange[]): Promise<StoreResult> => {
    const result = applyChanges(project, changes);
    return Promise.resolve(
      result.ok ? { ok: true, project: result.project, versions: new Map() } : result,
    );
  });
  return { apply, newId: (kind: string) => `${kind}_${String((n += 1)).padStart(6, "0")}` };
}

function renderPanel(canEdit = true) {
  const store = memoryStore();
  const onLoaded = vi.fn();
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <SourcePanel
          project={project}
          versions={new Map()}
          store={store}
          onLoaded={onLoaded}
          canEdit={canEdit}
        />
      </MantineProvider>
    </I18nextProvider>,
  );
  return { store, onLoaded };
}

async function chooseFile(file: File) {
  await userEvent.click(screen.getByRole("button", { name: "Import a data file" }));
  const dialog = await screen.findByRole("dialog", { name: "Import a data file" });
  const input = dialog.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  await userEvent.upload(input, file);
  return dialog;
}

/** The source the import created. */
const created = (store: ReturnType<typeof memoryStore>): Source => {
  const change = store.apply.mock.calls[0]?.[0]?.[0];
  if (change?.op !== "create" || change.kind !== "source") throw new Error("no table created");
  return change.value;
};

describe("the import wizard (B1, B2, ADR-0031)", () => {
  it(
    "imports a CSV file as a new table: structure, preview, review, and no values saved",
    async () => {
      const { store, onLoaded } = renderPanel();
      const csv =
        'Study export;;\nvisit_id;visit date;weight\n;;kg\nV1;25/03/2023;"70,5"\nV2;01/04/2023;80\n';
      const dialog = await chooseFile(new File([csv], "visits.csv", { type: "text/csv" }));
      expect(within(dialog).getByText("The data stays on this computer")).toBeTruthy();
      await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));

      // Structure: the delimiter found, the header on row 2 and a row of units skipped.
      expect(within(dialog).getByLabelText<HTMLSelectElement>("Delimiter").value).toBe(";");
      const headerRow = within(dialog).getByLabelText("Header row");
      await userEvent.clear(headerRow);
      await userEvent.type(headerRow, "2");
      const skip = within(dialog).getByLabelText(/Rows to skip/);
      await userEvent.clear(skip);
      await userEvent.type(skip, "1");
      expect(await within(dialog).findByText(/^3 columns, 2 rows read/)).toBeTruthy();
      expect(
        within(within(dialog).getByRole("table", { name: "Preview of the file" })).getByText(
          "70,5",
        ),
      ).toBeTruthy();
      await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));

      // Review: names and types proposed; the table name comes from the file.
      expect(within(dialog).getByLabelText<HTMLInputElement>("Table name").value).toBe("visits");
      expect(within(dialog).getByLabelText<HTMLInputElement>("Name of column B").value).toBe(
        "visit date",
      );
      expect(within(dialog).getByLabelText<HTMLSelectElement>("Type of column B").value).toBe(
        "date",
      );
      expect(within(dialog).getByText("dd/MM/yyyy")).toBeTruthy();
      expect(within(dialog).getByLabelText<HTMLSelectElement>("Type of column C").value).toBe(
        "decimal",
      );
      expect(within(dialog).getByText("decimals with a comma")).toBeTruthy();
      await userEvent.selectOptions(
        within(dialog).getByLabelText("Type of column A"),
        "categorical",
      );
      await userEvent.clear(within(dialog).getByLabelText("Name of column B"));
      await userEvent.type(within(dialog).getByLabelText("Name of column B"), "visit_date");
      await userEvent.click(within(dialog).getByRole("button", { name: "Create the table" }));

      expect(await screen.findByText("Table visits was created from the file.")).toBeTruthy();
      expect(onLoaded).toHaveBeenCalled();
      const source = created(store);
      expect(source).toMatchObject({
        name: "visits",
        import: {
          fileName: "visits.csv",
          fileKind: "data",
          delimiter: ";",
          encoding: "utf-8",
          headerRow: 2,
          skipRows: 1,
        },
        columns: [
          { name: "visit_id", dataType: "categorical", order: 0 },
          {
            name: "visit_date",
            originalName: "visit date",
            dataType: "date",
            dateFormat: "dd/MM/yyyy",
          },
          { name: "weight", dataType: "decimal", decimalSeparator: "," },
        ],
      });
      for (const value of ["V1", "70,5", "25/03/2023", "kg", "Study export"])
        expect(JSON.stringify(source)).not.toContain(value);
    },
    SLOW,
  );

  it(
    "reads a sheet of a workbook, and blocks what the table cannot hold",
    async () => {
      const { store } = renderPanel();
      const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
      const xlsx = zipSync({
        "xl/workbook.xml": strToU8(
          `<workbook ${main} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Notes" sheetId="1" r:id="rId1"/><sheet name="Patients" sheetId="2" r:id="rId2"/></sheets></workbook>`,
        ),
        "xl/_rels/workbook.xml.rels": strToU8(
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>`,
        ),
        "xl/styles.xml": strToU8(
          `<styleSheet ${main}><cellXfs><xf numFmtId="0"/><xf numFmtId="22"/></cellXfs></styleSheet>`,
        ),
        "xl/worksheets/sheet1.xml": strToU8(`<worksheet ${main}><sheetData/></worksheet>`),
        "xl/worksheets/sheet2.xml": strToU8(
          `<worksheet ${main}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>id</t></is></c><c r="B1" t="inlineStr"><is><t>admitted</t></is></c><c r="C1" t="inlineStr"><is><t>id</t></is></c></row><row r="2"><c r="A2"><v>1</v></c><c r="B2" s="1"><v>44986.5</v></c><c r="C2"><v>1</v></c><c r="D2" t="inlineStr"><is><t>stray</t></is></c></row></sheetData></worksheet>`,
        ),
      });
      const dialog = await chooseFile(new File([xlsx], "export.xlsx"));
      await userEvent.selectOptions(await within(dialog).findByLabelText("Sheet"), "Patients");
      await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));
      expect(within(dialog).queryByLabelText("Delimiter")).toBeNull();
      expect(await within(dialog).findByText("2023-03-01T12:00:00")).toBeTruthy();
      await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));

      const confirm = within(dialog).getByRole<HTMLButtonElement>("button", {
        name: "Create the table",
      });
      expect(within(dialog).getAllByText("Another column has the same name.")).toHaveLength(2);
      expect(within(dialog).getByText(/Column D has no header/)).toBeTruthy();
      expect(
        within(dialog).getByText("Give the time zone of the date-times, or change their type."),
      ).toBeTruthy();
      expect(confirm.disabled).toBe(true);

      await userEvent.click(within(dialog).getByLabelText("Import column C"));
      await userEvent.type(
        within(dialog).getByLabelText(/Time zone of the date-times/),
        "Europe/Rome",
      );
      await waitFor(() => {
        expect(confirm.disabled).toBe(false);
      });
      await userEvent.click(confirm);
      expect(await screen.findByText("Table Patients was created from the file.")).toBeTruthy();
      expect(created(store)).toMatchObject({
        name: "Patients",
        timeZone: "Europe/Rome",
        import: { fileName: "export.xlsx", sheet: "Patients", headerRow: 1, skipRows: 0 },
        columns: [
          { name: "id", dataType: "integer" },
          { name: "admitted", dataType: "dateTime" },
        ],
      });
      expect(created(store).columns).toHaveLength(2);
    },
    SLOW,
  );

  it(
    "says why a file cannot be read",
    async () => {
      renderPanel();
      const dialog = await chooseFile(new File([new Uint8Array([1, 2, 3])], "broken.xlsx"));
      expect(
        await within(dialog).findByText("the file is not an Excel workbook (.xlsx)"),
      ).toBeTruthy();
      expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled).toBe(
        true,
      );
    },
    SLOW,
  );

  it("lists the tables, and offers the import only to roles that edit", () => {
    renderPanel(false);
    const list = screen.getByRole("table", { name: "Source tables" });
    expect(within(list).getAllByRole("row")).toHaveLength(project.sources.length + 1);
    expect(screen.queryByRole("button", { name: "Import a data file" })).toBeNull();
  });
});
