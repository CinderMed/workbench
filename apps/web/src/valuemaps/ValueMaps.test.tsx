import { MantineProvider } from "@mantine/core";
import { type ProjectFile, isProjectFile } from "@cindermed/model";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import metastraProject from "../../../../fixtures/fml-examples/metastra/project.json";
import mimicProject from "../../../../fixtures/fml-examples/mimic-iv-demo/project.json";
import { createI18n } from "../i18n";
import { LocalApp } from "../local/LocalApp";
import { mockLayout } from "../test-layout";
import type { Validator } from "../validation/use-validation";
import { validateAll } from "../validation/validate";

const SLOW = 60_000;

let restore: (() => void) | undefined;
beforeEach(() => {
  restore = mockLayout(1600);
});
afterEach(() => {
  cleanup();
  restore?.();
});

const load = (document: unknown): ProjectFile => {
  const copy = JSON.parse(JSON.stringify(document)) as unknown;
  if (!isProjectFile(copy)) throw new Error("not a project");
  return copy;
};

const validator: Validator = (p) => validateAll(p, { message: "no definitions in this test" });

async function open(project: ProjectFile) {
  const download = vi.fn<(name: string, text: string) => void>();
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <LocalApp download={download} validator={validator} />
      </MantineProvider>
    </I18nextProvider>,
  );
  await userEvent.upload(
    screen.getByTestId("file-input"),
    new File([JSON.stringify(project)], "project.json"),
  );
  return { grid: await screen.findByRole("grid"), download };
}

async function saved(download: ReturnType<typeof vi.fn<(name: string, text: string) => void>>) {
  await userEvent.click(screen.getByRole("button", { name: "Download project" }));
  const [, text] = download.mock.calls.at(-1) ?? [];
  return load(JSON.parse(text ?? "{}"));
}

const mapNamed = (project: ProjectFile, name: string) => {
  const found = project.valueMaps.find((v) => v.name === name);
  if (found === undefined) throw new Error(`no value map ${name}`);
  return found;
};

/** A cell of a row, by the row's code and the column's position (Values is 6). */
function cell(grid: HTMLElement, code: string, column: number): HTMLElement {
  const row = within(grid)
    .getAllByRole("row")
    .find((r) => within(r).queryAllByRole("gridcell")[0]?.textContent === code);
  const found = row === undefined ? undefined : within(row).getAllByRole("gridcell")[column];
  if (found === undefined) throw new Error(`no cell ${code}/${String(column)}`);
  return found;
}

async function closed() {
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
  });
}

describe("the value maps tab (E1)", () => {
  it(
    "lists the maps with their target, entries and rows",
    async () => {
      const user = userEvent.setup();
      await open(load(metastraProject));
      await user.click(screen.getByRole("tab", { name: "Value maps · 5" }));
      const table = screen.getByRole("table", { name: "Value maps" });
      const rows = within(table).getAllByRole("row").slice(1);
      const names = rows.map((r) => within(r).getAllByRole("cell")[0]?.firstChild?.textContent);
      expect(names).toEqual([
        "administrativeGender",
        "hbUnit",
        "osteoStatus",
        "painLevel",
        "spineLevel",
      ]);
      const pain = rows[3];
      if (pain === undefined) throw new Error("no painLevel row");
      expect(
        within(pain)
          .getAllByRole("cell")
          .slice(1, 4)
          .map((c) => c.textContent),
      ).toEqual(["CodeableConcept", "5", "R-006"]);
    },
    SLOW,
  );

  it(
    "edits a code by hand, which becomes manual, and keeps the other entries as they were",
    async () => {
      const user = userEvent.setup();
      const { download } = await open(load(metastraProject));
      await user.click(screen.getByRole("tab", { name: "Value maps · 5" }));
      await user.click(screen.getByRole("button", { name: "Actions of osteoStatus" }));
      await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
      const dialog = await screen.findByRole("dialog", { name: "Value map osteoStatus" });
      expect(within(dialog).getByText("Used by R-011 (cond_osteoporosis_yn).")).toBeTruthy();

      const code = await within(dialog).findByLabelText("Code 1");
      await user.clear(code);
      await user.click(within(dialog).getByRole("button", { name: "Save value map" }));
      expect(
        await within(dialog).findByText(
          "Some entries are incomplete: see the entries marked in red.",
        ),
      ).toBeTruthy();
      expect(within(dialog).getByText("Type the code.")).toBeTruthy();

      await user.type(code, "unconfirmed");
      await user.click(within(dialog).getByRole("button", { name: "Save value map" }));
      await closed();
      expect(screen.getByText("Value map saved.")).toBeTruthy();

      const project = await saved(download);
      const before = mapNamed(load(metastraProject), "osteoStatus");
      const after = mapNamed(project, "osteoStatus");
      expect(after.entries[0].target).toEqual({
        system: "http://terminology.hl7.org/CodeSystem/condition-ver-status",
        code: "unconfirmed",
        verification: { status: "manual" },
      });
      expect(after.entries.slice(1)).toEqual(before.entries.slice(1));
    },
    SLOW,
  );

  it(
    "shows the allowed values without an entry and adds them back",
    async () => {
      const user = userEvent.setup();
      await open(load(metastraProject));
      await user.click(screen.getByRole("tab", { name: "Value maps · 5" }));
      await user.click(screen.getByRole("button", { name: "Actions of spineLevel" }));
      await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
      const dialog = await screen.findByRole("dialog", { name: "Value map spineLevel" });
      expect(within(dialog).queryByText(/allowed value has no entry/)).toBeNull();

      await user.click(within(dialog).getByRole("button", { name: "Remove entry 1" }));
      expect(within(dialog).getByText("1 allowed value has no entry")).toBeTruthy();
      const value = within(dialog).getByLabelText("Source value 1");
      await user.clear(value);
      await user.type(value, "99");
      expect(
        within(dialog).getByText("Not an allowed value of the column that uses this map."),
      ).toBeTruthy();
      expect(within(dialog).getByText("2 allowed values have no entry")).toBeTruthy();

      await user.click(within(dialog).getByRole("button", { name: "Add the missing values" }));
      expect(within(dialog).queryByText(/allowed values? ha(s|ve) no entry/)).toBeNull();
      expect(within(dialog).getByLabelText("Source value 4")).toHaveProperty("value", "1");
      expect(within(dialog).getByLabelText("Source label 4")).toHaveProperty("value", "C1");
      expect(within(dialog).getByText("5 of 5 entries")).toBeTruthy();
    },
    SLOW,
  );

  it(
    "creates a map from a column's allowed values and deletes it",
    async () => {
      const user = userEvent.setup();
      const { download } = await open(load(metastraProject));
      await user.click(screen.getByRole("tab", { name: "Value maps · 5" }));
      await user.click(screen.getByRole("button", { name: "New value map" }));
      const dialog = await screen.findByRole("dialog", { name: "New value map" });
      await user.type(within(dialog).getByLabelText(/^Name/), "painLEVEL");
      expect(within(dialog).getByText("Another value map has this name.")).toBeTruthy();
      await user.clear(within(dialog).getByLabelText(/^Name/));
      await user.type(within(dialog).getByLabelText(/^Name/), "osteoYesNo");
      await user.selectOptions(within(dialog).getByLabelText(/^Target/), "code");
      await user.selectOptions(
        within(dialog).getByLabelText(/^Entries from column/),
        "col_osteo_yn",
      );
      expect(within(dialog).getByText("3 of 3 entries")).toBeTruthy();
      await user.type(within(dialog).getByLabelText("Value 1"), "yes");
      await user.type(within(dialog).getByLabelText("Value 2"), "no");
      await user.selectOptions(within(dialog).getByLabelText("Action 3"), "absent");
      await user.click(within(dialog).getByRole("button", { name: "Save value map" }));
      await closed();
      expect(screen.getByRole("tab", { name: "Value maps · 6" })).toBeTruthy();

      const created = mapNamed(await saved(download), "osteoYesNo");
      expect(created).toMatchObject({
        target: "code",
        entries: [
          { sourceValue: "1", target: { value: "yes" }, action: { kind: "use" } },
          { sourceValue: "0", target: { value: "no" }, action: { kind: "use" } },
          { sourceValue: "-1", action: { kind: "absent" } },
        ],
        provenance: { kind: "user" },
      });

      await user.click(screen.getByRole("button", { name: "Actions of osteoYesNo" }));
      await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
      const confirm = await screen.findByRole("dialog", { name: "Delete value map" });
      expect(within(confirm).queryByText(/uses? this map/)).toBeNull();
      await user.click(within(confirm).getByRole("button", { name: "Delete" }));
      await closed();
      expect(screen.getByRole("tab", { name: "Value maps · 5" })).toBeTruthy();
    },
    SLOW,
  );

  it(
    "warns before deleting a map that rows use",
    async () => {
      const user = userEvent.setup();
      await open(load(metastraProject));
      await user.click(screen.getByRole("tab", { name: "Value maps · 5" }));
      await user.click(screen.getByRole("button", { name: "Actions of painLevel" }));
      await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
      const confirm = await screen.findByRole("dialog", { name: "Delete value map" });
      expect(within(confirm).getByText(/^1 row uses this map/)).toBeTruthy();
    },
    SLOW,
  );

  it(
    "filters the 46 lab items of MIMIC-IV",
    async () => {
      const user = userEvent.setup();
      await open(load(mimicProject));
      await user.click(screen.getByRole("tab", { name: /^Value maps/ }));
      await user.click(screen.getByRole("button", { name: "Actions of labItems" }));
      await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
      const dialog = await screen.findByRole("dialog", { name: "Value map labItems" });
      expect(within(dialog).getByText("46 of 46 entries")).toBeTruthy();
      await user.type(within(dialog).getByLabelText("Filter entries"), "specimen type");
      expect(within(dialog).getByText("1 of 46 entries")).toBeTruthy();
      expect(within(dialog).getAllByRole("listitem")).toHaveLength(1);
      await user.click(within(dialog).getByLabelText("Only entries to fix"));
      expect(within(dialog).getByText("0 of 46 entries")).toBeTruthy();
    },
    SLOW,
  );
});

describe("value actions (E6)", () => {
  it(
    "sets other elements for a value, and also sets one with a code",
    async () => {
      const user = userEvent.setup();
      const { download } = await open(load(metastraProject));
      await user.click(screen.getByRole("tab", { name: "Value maps · 5" }));
      await user.click(screen.getByRole("button", { name: "Actions of painLevel" }));
      await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
      const dialog = await screen.findByRole("dialog", { name: "Value map painLevel" });

      // Entry 5 (-1): set the Observation's status instead of a code.
      await user.selectOptions(await within(dialog).findByLabelText("Action 5"), "setElement");
      expect(within(dialog).getByText("Give at least one element to set.")).toBeTruthy();
      await user.click(within(dialog).getByRole("button", { name: "Elements set by entry 5" }));
      let sets = await screen.findByRole("dialog", { name: "Elements set by value -1" });
      await user.click(within(sets).getByRole("button", { name: "+ Element" }));
      await user.type(within(sets).getByLabelText("Element"), "code.text");
      expect(
        within(sets).getByText(
          "Only a top-level element of the resource can be set, such as status or priority.",
        ),
      ).toBeTruthy();
      await user.clear(within(sets).getByLabelText("Element"));
      await user.type(within(sets).getByLabelText("Element"), "status");
      await user.type(within(sets).getByLabelText(/^Value \(code\)/), "cancelled");
      await user.click(within(sets).getByRole("button", { name: "Done" }));
      expect(within(dialog).getByText("status = cancelled")).toBeTruthy();

      // Entry 1 (0): the code, and the interpretation too.
      await user.click(
        within(dialog).getByRole("button", { name: "Elements also set by entry 1" }),
      );
      sets = await screen.findByRole("dialog", { name: "Elements also set by value 0" });
      await user.click(within(sets).getByRole("button", { name: "+ Element" }));
      await user.type(within(sets).getByLabelText("Element"), "status");
      await user.type(within(sets).getByLabelText(/^Value \(code\)/), "final");
      await user.click(within(sets).getByRole("button", { name: "Done" }));
      expect(
        within(dialog).getByRole("button", { name: "Elements also set by entry 1" }).textContent,
      ).toBe("+ 1 element");

      await user.click(within(dialog).getByRole("button", { name: "Save value map" }));
      await closed();
      const pain = mapNamed(await saved(download), "painLevel");
      expect(pain.entries[4]?.action).toEqual({
        kind: "setElement",
        set: [{ path: "status", value: { type: "code", value: "cancelled" } }],
      });
      expect(pain.entries[0].action).toEqual({
        kind: "use",
        also: [{ path: "status", value: { type: "code", value: "final" } }],
      });
      expect(pain.entries[1]).toEqual(mapNamed(load(metastraProject), "painLevel").entries[1]);
    },
    SLOW,
  );
});

describe("shared maps (E5)", () => {
  it(
    "offers the maps that fit the column first, says which rows share one, and makes a new one",
    async () => {
      const user = userEvent.setup();
      const { grid, download } = await open(load(metastraProject));
      await user.dblClick(cell(grid, "R-011", 5));
      const dialog = await screen.findByRole("dialog", {
        name: "Transform of R-011 (cond_osteoporosis_yn)",
      });
      const select = within(dialog).getByLabelText("Value map");
      const options = within(select)
        .getAllByRole("option")
        .map((o) => o.textContent);
      expect(options[1]).toBe("osteoStatus → CodeableConcept (3 values) · covers every value");
      expect(options).toContain(
        "painLevel → CodeableConcept (5 values) · 2 values not in the column",
      );
      expect(within(dialog).queryByText(/^Shared with/)).toBeNull();

      await user.selectOptions(select, "vm_painlevel");
      expect(
        within(dialog).getByText("Shared with row R-006: a change to the map applies there too."),
      ).toBeTruthy();

      // A new map, proposed from the column's allowed values.
      await user.click(within(dialog).getByRole("button", { name: "New value map…" }));
      const editor = await screen.findByRole("dialog", { name: "New value map" });
      expect(within(editor).getByLabelText(/^Name/)).toHaveProperty(
        "value",
        "condOsteoporosisYnCodes",
      );
      expect(within(editor).getByText("3 of 3 entries")).toBeTruthy();
      await user.selectOptions(within(editor).getByLabelText(/^Target/), "code");
      for (const [n, value] of [
        ["1", "yes"],
        ["2", "no"],
        ["3", "unknown"],
      ] as const)
        await user.type(within(editor).getByLabelText(`Value ${n}`), value);
      await user.click(within(editor).getByRole("button", { name: "Save value map" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "New value map" })).toBeNull();
      });
      const created = within(dialog).getByLabelText<HTMLSelectElement>("Value map");
      expect(created.selectedOptions[0]?.textContent).toBe(
        "condOsteoporosisYnCodes → code (3 values) · covers every value",
      );
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      await closed();

      const project = await saved(download);
      const map = mapNamed(project, "condOsteoporosisYnCodes");
      expect(project.mappings.find((m) => m.code === "R-011")?.transform).toEqual({
        kind: "valueMap",
        valueMapId: map.id,
      });
    },
    SLOW,
  );
});

describe("bulk import of entries (E1b)", () => {
  it(
    "imports entries from a CSV file, merged into the map, after the code system is given",
    async () => {
      const user = userEvent.setup();
      const { download } = await open(load(metastraProject));
      await user.click(screen.getByRole("tab", { name: "Value maps · 5" }));
      await user.click(screen.getByRole("button", { name: "Actions of painLevel" }));
      await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
      const editor = await screen.findByRole("dialog", { name: "Value map painLevel" });
      await user.click(within(editor).getByRole("button", { name: "Import entries…" }));
      const dialog = await screen.findByRole("dialog", { name: "Import entries from a file" });
      const input = dialog.querySelector<HTMLInputElement>('input[type="file"]');
      if (input === null) throw new Error("no file input");
      const csv = [
        "value,label,code,action",
        "0,no pain,373067005,",
        "2,moderate,6736007,",
        "3,severe,,skip",
      ];
      await user.upload(input, new File([csv.join("\n")], "pain.csv", { type: "text/csv" }));

      expect(
        await within(dialog).findByText("2 rows to fix in the file or the choices"),
      ).toBeTruthy();
      expect(within(dialog).getByText("Row 2: Type the code system.")).toBeTruthy();
      expect(within(dialog).getByRole("button", { name: "Import" })).toHaveProperty(
        "disabled",
        true,
      );

      await user.type(
        within(dialog).getByLabelText(/^Code system for every row/),
        "http://snomed.info/sct",
      );
      expect(
        within(dialog).getByText("The import adds 0 entries, changes 3 and keeps 2 as they are."),
      ).toBeTruthy();
      const preview = within(dialog).getByRole("table", { name: "First entries of the file" });
      expect(within(preview).getAllByRole("row")).toHaveLength(4);
      await user.click(within(dialog).getByRole("button", { name: "Import" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Import entries from a file" })).toBeNull();
      });

      expect(within(editor).getByLabelText("Action 4")).toHaveProperty("value", "skipInstance");
      await user.click(within(editor).getByRole("button", { name: "Save value map" }));
      await closed();
      const pain = mapNamed(await saved(download), "painLevel");
      expect(pain.entries.map((e) => e.sourceValue)).toEqual(["0", "1", "2", "3", "-1"]);
      expect(pain.entries[2]).toEqual({
        sourceValue: "2",
        sourceLabel: "moderate",
        target: { system: "http://snomed.info/sct", code: "6736007" },
        action: { kind: "use" },
      });
      expect(pain.entries[3]?.action).toEqual({ kind: "skipInstance" });
    },
    SLOW,
  );

  it(
    "marks the values the map does not cover absent in one action",
    async () => {
      const user = userEvent.setup();
      const { download } = await open(load(metastraProject));
      await user.click(screen.getByRole("tab", { name: "Value maps · 5" }));
      await user.click(screen.getByRole("button", { name: "Actions of spineLevel" }));
      await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
      const editor = await screen.findByRole("dialog", { name: "Value map spineLevel" });
      await user.click(within(editor).getByRole("button", { name: "Remove entry 1" }));
      await user.click(within(editor).getByRole("button", { name: "Remove entry 1" }));
      expect(within(editor).getByText("2 allowed values have no entry")).toBeTruthy();
      await user.click(within(editor).getByRole("button", { name: "Mark them absent" }));
      expect(within(editor).queryByText(/allowed values? ha(s|ve) no entry/)).toBeNull();
      await user.click(within(editor).getByRole("button", { name: "Save value map" }));
      await closed();
      const spine = mapNamed(await saved(download), "spineLevel");
      expect(spine.entries.slice(2)).toEqual([
        { sourceValue: "1", sourceLabel: "C1", action: { kind: "absent" } },
        { sourceValue: "2", sourceLabel: "C2", action: { kind: "absent" } },
      ]);
    },
    SLOW,
  );
});

describe("the Values cell of a value map row", () => {
  it(
    "opens the row's value map, while other rows keep the transform editor",
    async () => {
      const user = userEvent.setup();
      const { grid } = await open(load(metastraProject));
      await user.click(cell(grid, "R-006", 6));
      await user.keyboard("{Enter}");
      const dialog = await screen.findByRole("dialog", { name: "Value map painLevel" });
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await closed();

      await user.dblClick(cell(grid, "R-010", 6));
      expect(await screen.findByRole("dialog", { name: /^Transform of R-010/ })).toBeTruthy();
    },
    SLOW,
  );
});
