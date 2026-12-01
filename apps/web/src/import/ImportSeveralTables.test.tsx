import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type ProjectFile, type Source, applyChanges, newProject } from "@cindermed/model";
import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import motu from "../../../../fixtures/fml-examples/motu/project.json";
import { createI18n } from "../i18n";
import type { StoreChange, StoreResult } from "../storage/project-store";
import { mockLayout } from "../test-layout";
import { SourcePanel } from "./SourcePanel";

/** Whole flows through the UI: slower than the default under the parallel suite. */
const SLOW = 120_000;

let restore: (() => void) | undefined;
beforeEach(() => {
  restore = mockLayout(260);
});
afterEach(() => {
  cleanup();
  restore?.();
});

const data = (name: string) =>
  readFileSync(
    resolve(import.meta.dirname, `../../../../fixtures/fml-examples/motu/test-data/${name}.csv`),
    "utf8",
  );
const fixture = motu as unknown as ProjectFile;

/** New ids, unique in the whole test file. */
let lastId = 0;
const newId = (kind: string) => `${kind}_${String((lastId += 1))}`;

/** A store over a project kept in memory, as the API store keeps it. */
function Harness({ start, onApply }: { start: ProjectFile; onApply: (p: ProjectFile) => void }) {
  const [project, setProject] = useState(start);
  const apply = (changes: readonly StoreChange[]): Promise<StoreResult> => {
    const result = applyChanges(project, changes);
    if (result.ok) onApply(result.project);
    return Promise.resolve(
      result.ok ? { ok: true, project: result.project, versions: new Map() } : result,
    );
  };
  return (
    <SourcePanel
      project={project}
      versions={new Map()}
      store={{ apply, newId }}
      onLoaded={(loaded) => {
        setProject(loaded.project);
      }}
      canEdit
    />
  );
}

function renderPanel(start: ProjectFile) {
  const saved = vi.fn<(p: ProjectFile) => void>();
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <Harness start={start} onApply={saved} />
      </MantineProvider>
    </I18nextProvider>,
  );
  return () => {
    const last = saved.mock.calls.at(-1)?.[0];
    if (last === undefined) throw new Error("nothing saved");
    return last;
  };
}

interface Table {
  readonly file: string;
  readonly csv: string;
  readonly types: Readonly<Record<string, string>>;
  readonly key: readonly string[];
  readonly description: string;
}

/** Imports one data file as a new table through the wizard. */
async function importTable(table: Table, check?: (dialog: HTMLElement) => Promise<void>) {
  await userEvent.click(screen.getByRole("button", { name: "Import a data file" }));
  const dialog = await screen.findByRole("dialog", { name: "Import a data file" });
  const input = dialog.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  await userEvent.upload(input, new File([table.csv], table.file, { type: "text/csv" }));
  await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));
  await within(dialog).findByText(/^3 columns/);
  await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));
  for (const [letter, type] of Object.entries(table.types))
    await userEvent.selectOptions(within(dialog).getByLabelText(`Type of column ${letter}`), type);
  for (const letter of table.key)
    await userEvent.click(within(dialog).getByLabelText(`Column ${letter} in the row key`));
  await userEvent.click(within(dialog).getByLabelText("Description"));
  await userEvent.paste(table.description);
  await check?.(dialog);
  await userEvent.click(within(dialog).getByRole("button", { name: "Create the table" }));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
  });
}

/** What the comparison with the fixture looks at: the structure of each table, ids left out. */
const structure = (sources: readonly Source[]) =>
  sources.map((s) => ({
    name: s.name,
    description: s.description,
    rowKey: (s.rowKey ?? []).map((id) => s.columns.find((c) => c.id === id)?.name),
    columns: s.columns.map((c) => ({
      name: c.name,
      dataType: c.dataType,
      dateFormat: "dateFormat" in c ? c.dateFormat : undefined,
    })),
  }));

describe("several tables in one project (B11, #109, module 5 done-when)", () => {
  it(
    "imports MOTU's three tables into one project, each with its row key",
    async () => {
      // A new project starts with a table typed by hand: the MOTU tables replace it.
      const start = newProject(["AnonymousID"], {
        name: "MOTU",
        fhirVersion: "4.0.1",
        canonicalBase: "https://example.org/fhir/motu",
        table: "Draft",
      });
      const last = renderPanel(start);

      await importTable({
        file: "MotuPatient.csv",
        csv: data("MotuPatient"),
        types: { A: "string", B: "categorical" },
        key: ["A"],
        description: "Demographics of amputee patients.",
      });
      // A second stay of the same patient (synthetic): the patient id alone repeats.
      await importTable(
        {
          file: "HospitalStay.csv",
          csv: `${data("HospitalStay")}1042,02/02/2024,20/02/2024\n`,
          types: { A: "string" },
          key: ["A"],
          description: "Rehabilitation stays: one or more per patient.",
        },
        async (dialog) => {
          expect(
            within(dialog).getByText(
              "1 row repeats the row key of an earlier row: the key does not identify each row.",
            ),
          ).toBeTruthy();
          await userEvent.click(within(dialog).getByLabelText("Column B in the row key"));
          expect(within(dialog).getByText("Row key: AnonymousID + AdmissionDate")).toBeTruthy();
          expect(within(dialog).queryByText(/repeats the row key/)).toBeNull();
        },
      );
      await importTable({
        file: "Fall.csv",
        csv: data("Fall"),
        types: { A: "string" },
        key: ["A", "B", "C"],
        description: "Falls that happened during a stay.",
      });

      const list = screen.getByRole("table", { name: "Source tables" });
      expect(within(list).getAllByRole("row")).toHaveLength(5);
      expect(within(list).getByText("AnonymousID + AdmissionDate + FallDate")).toBeTruthy();

      // The table typed by hand goes.
      await userEvent.click(screen.getByRole("button", { name: "Actions on table Draft" }));
      await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
      const dialog = await screen.findByRole("dialog", { name: "Delete table Draft" });
      expect(within(dialog).getByText("Delete table Draft and its column?")).toBeTruthy();
      await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
      expect(await screen.findByText("Table Draft was deleted.")).toBeTruthy();

      const project = last();
      expect(structure(project.sources)).toEqual(structure(fixture.sources));
      // Only the structure is saved, never a value of the files.
      for (const value of ["1042", "14/02/1951", "03/09/2023", "17/09/2023"])
        expect(JSON.stringify(project)).not.toContain(value);
    },
    SLOW,
  );

  it(
    "edits a table's name, description and row key, and keeps the last table",
    async () => {
      const last = renderPanel(structuredClone(fixture));
      await userEvent.click(screen.getByRole("button", { name: "Actions on table HospitalStay" }));
      await userEvent.click(await screen.findByRole("menuitem", { name: "Properties" }));
      const dialog = await screen.findByRole("dialog", { name: "Table HospitalStay" });
      const name = within(dialog).getByLabelText("Name");
      await userEvent.clear(name);
      await userEvent.type(name, "Fall");
      expect(
        within(dialog).getByText("The project already has a table with this name."),
      ).toBeTruthy();
      await userEvent.clear(name);
      await userEvent.type(name, "Stay");
      expect(within(dialog).getByText(/use this table: they refer to it by id/)).toBeTruthy();
      await userEvent.click(within(dialog).getByLabelText("Row key: AdmissionDate"));
      expect(within(dialog).getByText("Row key: AnonymousID")).toBeTruthy();
      expect(within(dialog).getByText(/changing it changes those ids/)).toBeTruthy();
      await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
      expect(await screen.findByText("Table Stay was saved.")).toBeTruthy();
      const stay = last().sources.find((s) => s.id === "src_stay");
      expect(stay).toMatchObject({ name: "Stay", rowKey: ["col_s_id"] });
      expect(stay?.columns).toHaveLength(3);

      // A table in use can go: what used it reports errors until fixed.
      await userEvent.click(screen.getByRole("button", { name: "Actions on table Fall" }));
      await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
      const deleting = await screen.findByRole("dialog", { name: "Delete table Fall" });
      expect(within(deleting).getByText(/stays and reports errors until you fix it/)).toBeTruthy();
      await userEvent.click(within(deleting).getByRole("button", { name: "Delete" }));
      expect(await screen.findByText("Table Fall was deleted.")).toBeTruthy();
      expect(last().sources.map((s) => s.name)).toEqual(["MotuPatient", "Stay"]);
    },
    SLOW,
  );
});
