import { type Column, type ProjectFile, applyChanges } from "@cindermed/model";
import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import metastra from "../../../../fixtures/fml-examples/metastra/project.json";
import { createI18n } from "../i18n";
import type { StoreChange, StoreResult } from "../storage/project-store";
import { SourcePanel } from "./SourcePanel";

afterEach(cleanup);

/** Whole flows through the UI: slower than the default under the parallel suite. */
const SLOW = 60_000;

/** Types a long text at once (a paste): key-by-key typing is slow under the whole parallel suite. */
const fill = async (element: HTMLElement, text: string) => {
  await userEvent.click(element);
  await userEvent.paste(text);
};

const project = metastra as unknown as ProjectFile;
const table = project.sources[0];

function renderPanel(canEdit: boolean, change: (p: ProjectFile) => ProjectFile = (p) => p) {
  const current = change(structuredClone(project));
  const apply = vi.fn((changes: readonly StoreChange[]): Promise<StoreResult> => {
    const result = applyChanges(current, changes);
    return Promise.resolve(
      result.ok ? { ok: true, project: result.project, versions: new Map() } : result,
    );
  });
  const onLoaded = vi.fn();
  const versions = new Map([
    ["column/col_gender", "3"],
    [`source/${table.id}`, "5"],
  ]);
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <SourcePanel
          project={current}
          versions={versions}
          store={{ apply, newId: () => "x_000001" }}
          onLoaded={onLoaded}
          canEdit={canEdit}
        />
      </MantineProvider>
    </I18nextProvider>,
  );
  return { apply, onLoaded };
}

const saved = (apply: ReturnType<typeof renderPanel>["apply"]): Column => {
  const first = apply.mock.calls[0]?.[0][0];
  if (first?.op !== "update" || first.kind !== "column") throw new Error("no column saved");
  return first.value;
};

describe("the column dictionary (B4, B5)", () => {
  it(
    "lists the columns, flags those without a description, and edits one",
    async () => {
      const { apply } = renderPanel(true, (p) => {
        const gender = p.sources[0].columns.find((c) => c.id === "col_gender");
        if (gender !== undefined) delete gender.description;
        return p;
      });
      await userEvent.click(screen.getByRole("button", { name: "Columns of FirstOverview" }));
      expect(screen.getByText("1 column without a description")).toBeTruthy();
      const list = screen.getByRole("table", { name: "Columns of FirstOverview" });
      expect(within(list).getByText("No description")).toBeTruthy();

      await userEvent.click(screen.getByRole("button", { name: "Edit patient_gender" }));
      const drawer = await screen.findByRole("dialog", { name: "Column patient_gender" });
      await userEvent.type(
        within(drawer).getByLabelText(/Semantic description/),
        "Administrative gender.",
      );
      expect(within(drawer).getByText("2 allowed values")).toBeTruthy();
      await userEvent.type(
        within(drawer).getByLabelText(/^Paste values/),
        "Female, female | U, unknown",
      );
      await userEvent.click(within(drawer).getByRole("button", { name: "Add the pasted values" }));
      expect(within(drawer).getByText("3 allowed values")).toBeTruthy();
      await userEvent.type(within(drawer).getByLabelText("Description of value 3"), "not stated");
      await userEvent.click(within(drawer).getByRole("button", { name: "Remove value Male" }));
      await userEvent.click(within(drawer).getByRole("button", { name: "Save" }));

      expect(await screen.findByText("Column patient_gender was saved.")).toBeTruthy();
      expect(apply.mock.calls[0]?.[0]?.[0]).toMatchObject({ readVersion: "3" });
      expect(saved(apply)).toMatchObject({
        description: "Administrative gender.",
        allowedValues: [
          { code: "Female", label: "female" },
          { code: "U", label: "unknown", description: "not stated" },
        ],
      });
    },
    SLOW,
  );

  it(
    "changes a type with its formats, and blocks what would be invalid",
    async () => {
      const { apply } = renderPanel(true);
      await userEvent.click(screen.getByRole("button", { name: "Columns of FirstOverview" }));
      await userEvent.click(screen.getByRole("button", { name: "Edit patient_gender" }));
      const drawer = await screen.findByRole("dialog", { name: "Column patient_gender" });
      await userEvent.selectOptions(within(drawer).getByLabelText("Type"), "multipleChoice");
      const separator = within(drawer).getByLabelText(/Separator of several values/);
      expect((separator as HTMLInputElement).value).toBe(",");
      await userEvent.clear(separator);
      const save = within(drawer).getByRole<HTMLButtonElement>("button", { name: "Save" });
      expect(within(drawer).getByText("Give the separator of several values.")).toBeTruthy();
      expect(save.disabled).toBe(true);
      await userEvent.type(separator, ";");
      await userEvent.selectOptions(within(drawer).getByLabelText("Type"), "dateTime");
      await fill(within(drawer).getByLabelText(/^Date format/), "dd/MM/yyyy HH:mm");
      await userEvent.type(
        within(drawer).getByLabelText(/^Time zone of this column/),
        "Europe/Rome",
      );
      await userEvent.type(within(drawer).getByLabelText(/^Missing values/), "NA{enter}");
      await waitFor(() => {
        expect(save.disabled).toBe(false);
      });
      await userEvent.click(save);
      expect(await screen.findByText("Column patient_gender was saved.")).toBeTruthy();
      const column = saved(apply);
      expect(column).toMatchObject({
        dataType: "dateTime",
        dateFormat: "dd/MM/yyyy HH:mm",
        timeZone: "Europe/Rome",
        missingValues: ["NA"],
      });
      expect(column).not.toHaveProperty("multiValue");
    },
    SLOW,
  );

  it(
    "saves the table's time zone",
    async () => {
      const { apply } = renderPanel(true);
      await userEvent.click(screen.getByRole("button", { name: "Columns of FirstOverview" }));
      const zone = screen.getByLabelText(/Time zone of the table's date-times/);
      await fill(zone, "Europe/Romee");
      expect(
        screen.getByText("Not an IANA zone (Europe/Rome) or an offset (+01:00)."),
      ).toBeTruthy();
      await userEvent.type(zone, "{backspace}");
      await userEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText("The time zone of FirstOverview was saved.")).toBeTruthy();
      expect(apply.mock.calls[0]?.[0]?.[0]).toMatchObject({
        op: "update",
        kind: "source",
        readVersion: "5",
        value: { timeZone: "Europe/Rome" },
      });
    },
    SLOW,
  );

  it(
    "shows a viewer the dictionary without changing it",
    async () => {
      renderPanel(false);
      await userEvent.click(screen.getByRole("button", { name: "Columns of FirstOverview" }));
      await userEvent.click(screen.getByRole("button", { name: "View patient_gender" }));
      const drawer = await screen.findByRole("dialog", { name: "Column patient_gender" });
      expect(within(drawer).queryByRole("button", { name: "Save" })).toBeNull();
      expect(within(drawer).queryByLabelText(/^Paste values/)).toBeNull();
      expect(screen.queryAllByRole("button", { name: "Save" })).toHaveLength(0);
    },
    SLOW,
  );
});
