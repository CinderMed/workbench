import { type ProjectFile, applyChanges } from "@cindermed/model";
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

function renderEditor() {
  let n = 0;
  const apply = vi.fn((changes: readonly StoreChange[]): Promise<StoreResult> => {
    const result = applyChanges(project, changes);
    return Promise.resolve(
      result.ok ? { ok: true, project: result.project, versions: new Map() } : result,
    );
  });
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <SourcePanel
          project={project}
          versions={new Map()}
          store={{ apply, newId: (kind) => `${kind}_${String((n += 1)).padStart(6, "0")}` }}
          onLoaded={vi.fn()}
          canEdit
        />
      </MantineProvider>
    </I18nextProvider>,
  );
  return apply;
}

const open = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Columns of FirstOverview" }));
};
const act = async (variable: string, item: string) => {
  // The previous action's dialog closes first.
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  await userEvent.click(screen.getByRole("button", { name: `Actions on ${variable}` }));
  await userEvent.click(await screen.findByRole("menuitem", { name: item }, { timeout: 10_000 }));
  return screen.findByRole("dialog");
};
const batch = (apply: ReturnType<typeof renderEditor>, call = 0) =>
  (apply.mock.calls[call]?.[0] ?? []).map((c) => `${c.op} ${c.kind}`);

describe("the source editor (B6)", () => {
  it(
    "groups variables by section and finds them",
    async () => {
      renderEditor();
      await open();
      const list = screen.getByRole("table", { name: "Columns of FirstOverview" });
      expect(within(list).getByText("Blood test")).toBeTruthy();
      expect(within(list).getByText("Demographic data")).toBeTruthy();
      await userEvent.type(screen.getByLabelText("Search variables"), "bloodt");
      // Only the Blood test section is left, with its two variables.
      expect(within(list).queryByText("patient_id")).toBeNull();
      expect(within(list).queryByText("Demographic data")).toBeNull();
      expect(within(list).getByText("obs_bloodt_hb")).toBeTruthy();
      expect(within(list).getByText("obs_bloodt_hb_spec")).toBeTruthy();
    },
    SLOW,
  );

  it(
    "creates a variable and a section",
    async () => {
      const apply = renderEditor();
      await open();
      await userEvent.click(screen.getByRole("button", { name: "+ Variable" }));
      let dialog = await screen.findByRole("dialog", { name: "New variable" });
      await userEvent.type(within(dialog).getByLabelText("Name"), "patient_id");
      expect(
        within(dialog).getByText("The table already has a variable with this name."),
      ).toBeTruthy();
      await userEvent.type(within(dialog).getByLabelText("Name"), "_2");
      await userEvent.selectOptions(within(dialog).getByLabelText("Type"), "integer");
      await userEvent.selectOptions(within(dialog).getByLabelText("Section"), "Pain");
      await userEvent.click(within(dialog).getByRole("button", { name: "Create" }));
      expect(await screen.findByText("Variable patient_id_2 was created.")).toBeTruthy();
      expect(apply.mock.calls[0]?.[0][0]).toMatchObject({
        op: "create",
        kind: "column",
        value: {
          name: "patient_id_2",
          dataType: "integer",
          sectionId: "sec_pain",
          provenance: { kind: "user" },
        },
      });

      await userEvent.click(screen.getByRole("button", { name: "+ Section" }));
      dialog = await screen.findByRole("dialog", { name: "Section" });
      await userEvent.type(within(dialog).getByLabelText("Section name"), "Imaging");
      await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
      expect(await screen.findByText("Section Imaging was saved.")).toBeTruthy();
      expect(batch(apply, 1)).toEqual(["update source"]);
    },
    SLOW,
  );

  it(
    "renames a variable, saying what uses it and that the data's name stays as the alias",
    async () => {
      const apply = renderEditor();
      await open();
      const dialog = await act("obs_bloodt_hb_spec", "Rename");
      const input = within(dialog).getByLabelText("New name");
      await userEvent.clear(input);
      await fill(input, "obs_bloodt_hb_unit");
      expect(within(dialog).getByText(/1 mapping row or role uses this variable/)).toBeTruthy();
      expect(within(dialog).getByText(/still called obs_bloodt_hb_spec/)).toBeTruthy();
      await userEvent.click(within(dialog).getByRole("button", { name: "Rename" }));
      expect(
        await screen.findByText("The variable is now called obs_bloodt_hb_unit."),
      ).toBeTruthy();
      expect(apply.mock.calls[0]?.[0][0]).toMatchObject({
        value: { name: "obs_bloodt_hb_unit", originalName: "obs_bloodt_hb_spec" },
      });
    },
    SLOW,
  );

  it(
    "merges, splits and deletes, showing their effect first",
    async () => {
      const apply = renderEditor();
      await open();
      let dialog = await act("obs_bloodt_hb", "Merge with the variable below");
      expect(
        within(dialog).getByText(
          "obs_bloodt_hb_spec is deleted; its 1 use now points at obs_bloodt_hb.",
        ),
      ).toBeTruthy();
      await userEvent.click(within(dialog).getByRole("button", { name: "Merge" }));
      expect(
        await screen.findByText("obs_bloodt_hb_spec was merged into obs_bloodt_hb."),
      ).toBeTruthy();
      expect(batch(apply, 0)).toEqual(["update column", "update mapping", "delete column"]);

      dialog = await act("obs_pain_axial_intervals", "Split into several variables");
      await userEvent.type(
        within(dialog).getByLabelText(/Names of the new columns/),
        "pain_rest, pain_rest",
      );
      expect(within(dialog).getByText("A name appears twice.")).toBeTruthy();
      await userEvent.clear(within(dialog).getByLabelText(/Names of the new columns/));
      await userEvent.type(
        within(dialog).getByLabelText(/Names of the new columns/),
        "pain_rest{enter}pain_move",
      );
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Split into several variables" }),
      );
      expect(
        await screen.findByText("2 columns were created from obs_pain_axial_intervals."),
      ).toBeTruthy();
      expect(batch(apply, 1)).toEqual(["create column", "create column"]);

      dialog = await act("patient_gender", "Delete (1 use)");
      expect(within(dialog).getByText(/1 mapping row or role uses this variable/)).toBeTruthy();
      await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
      expect(await screen.findByText("patient_gender was deleted.")).toBeTruthy();
      expect(batch(apply, 2)).toEqual(["delete column"]);
    },
    SLOW,
  );

  it(
    "moves and duplicates a variable",
    async () => {
      const apply = renderEditor();
      await open();
      const dialog = await act("patient_id", "Move to section");
      await userEvent.selectOptions(within(dialog).getByLabelText("Section"), "Demographic data");
      await userEvent.click(within(dialog).getByRole("button", { name: "Move to section" }));
      expect(await screen.findByText("patient_id was moved.")).toBeTruthy();
      expect(apply.mock.calls[0]?.[0][0]).toMatchObject({ value: { sectionId: "sec_demo" } });
      // The Move dialog closes first: while it does, it takes the focus back and would close the
      // menu opened next (this step failed on main under CI load, #248).
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      await userEvent.click(screen.getByRole("button", { name: "Actions on patient_birthdate" }));
      await userEvent.click(
        await screen.findByRole("menuitem", { name: "Duplicate" }, { timeout: 10_000 }),
      );
      await waitFor(() => {
        expect(apply).toHaveBeenCalledTimes(2);
      });
      expect(
        await screen.findByText("patient_birthdate was duplicated.", {}, { timeout: 5_000 }),
      ).toBeTruthy();
      expect(apply.mock.calls[1]?.[0][0]).toMatchObject({
        op: "create",
        value: { name: "patient_birthdate_copy" },
      });
    },
    SLOW,
  );
});
