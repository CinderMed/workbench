import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Column, type ProjectFile, type ValueMap, applyChanges } from "@cindermed/model";
import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import mimic from "../../../../fixtures/fml-examples/mimic-iv-demo/project.json";
import { createI18n } from "../i18n";
import type { StoreChange, StoreResult } from "../storage/project-store";
import { mockLayout } from "../test-layout";
import { SourcePanel } from "./SourcePanel";

/** Whole flows through the UI: slower than the default under the parallel suite. */
const SLOW = 60_000;

let restore: (() => void) | undefined;
beforeEach(() => {
  restore = mockLayout(260);
});
afterEach(() => {
  cleanup();
  restore?.();
});

const dLabitems = readFileSync(
  resolve(
    import.meta.dirname,
    "../../../../fixtures/fml-examples/mimic-iv-demo/test-data/d_labitems.csv",
  ),
);
const fixture = mimic as unknown as ProjectFile;
const fixtureItemid = fixture.sources.flatMap((s) => s.columns).find((c) => c.name === "itemid");

/** The MIMIC project as a data-file import leaves it: itemid an integer without allowed values. */
function bareProject(): ProjectFile {
  const copy = structuredClone(fixture);
  for (const source of copy.sources)
    source.columns = source.columns.map((c): Column =>
      c.name === "itemid" ? { id: c.id, name: "itemid", dataType: "integer" } : c,
    ) as typeof source.columns;
  return copy;
}

function renderPanel(project: ProjectFile) {
  const apply = vi.fn((changes: readonly StoreChange[]): Promise<StoreResult> => {
    const result = applyChanges(project, changes);
    return Promise.resolve(
      result.ok ? { ok: true, project: result.project, versions: new Map() } : result,
    );
  });
  const versions = new Map([[`column/${fixtureItemid?.id ?? ""}`, "7"]]);
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <SourcePanel
          project={project}
          versions={versions}
          store={{ apply, newId: (kind) => `${kind}_000001` }}
          onLoaded={vi.fn()}
          canEdit
        />
      </MantineProvider>
    </I18nextProvider>,
  );
  return apply;
}

async function toCodes(file: File) {
  await userEvent.click(screen.getByRole("button", { name: "Import a data file" }));
  const dialog = await screen.findByRole("dialog", { name: "Import a data file" });
  const input = dialog.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  await userEvent.upload(input, file);
  await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));
  await userEvent.click(within(dialog).getByText("Code table (allowed values of a column)"));
  await userEvent.click(within(dialog).getByRole("button", { name: "Next" }));
  return dialog;
}

describe("the code-table import (B3, #111, module 5 done-when)", () => {
  it(
    "imports d_labitems as the allowed values of itemid, with a draft value map",
    async () => {
      const apply = renderPanel(bareProject());
      const dialog = await toCodes(new File([dLabitems], "d_labitems.csv", { type: "text/csv" }));

      // The code and label columns, and itemid of Labevents as the target, all proposed.
      expect(within(dialog).getByLabelText<HTMLSelectElement>("Code column").value).toBe("0");
      expect(within(dialog).getByLabelText<HTMLSelectElement>("Label column").value).toBe("1");
      expect(
        within(dialog).getByLabelText<HTMLSelectElement>("Column that takes the codes").value,
      ).toBe(fixtureItemid?.id);
      expect(within(dialog).getByText("46 codes")).toBeTruthy();
      expect(
        within(dialog).getByText("46 new, 0 with a new label, 0 unchanged, 0 removed"),
      ).toBeTruthy();
      expect(
        within(dialog).getByText(
          "itemid is integer: it becomes categorical, with these codes as its allowed values.",
        ),
      ).toBeTruthy();
      // A virtualized list: some codes in the page, not all.
      const items = within(
        within(dialog).getByRole("list", { name: "Codes of the file" }),
      ).getAllByRole("listitem");
      expect(items.length).toBeGreaterThan(0);
      expect(items.length).toBeLessThan(46);
      expect(items[0]?.textContent).toContain("Specimen Type");

      await userEvent.click(
        within(dialog).getByLabelText("Also create a draft value map from these codes"),
      );
      const confirm = within(dialog).getByRole<HTMLButtonElement>("button", {
        name: "Import the codes",
      });
      expect(within(dialog).getByText(/Give the code system of the value map/)).toBeTruthy();
      expect(confirm.disabled).toBe(true);
      await userEvent.type(
        within(dialog).getByLabelText("Code system (URL)"),
        "http://mimic.mit.edu/fhir/mimic/CodeSystem/mimic-d-labitems",
      );
      await waitFor(() => {
        expect(confirm.disabled).toBe(false);
      });
      await userEvent.click(confirm);
      expect(
        await screen.findByText(
          "The allowed values of itemid were imported, with the draft value map itemidCodes.",
        ),
      ).toBeTruthy();

      const changes = apply.mock.calls[0]?.[0] ?? [];
      expect(changes[0]).toMatchObject({
        op: "update",
        kind: "column",
        id: fixtureItemid?.id,
        readVersion: "7",
      });
      const column = (changes[0] as { value: Column }).value;
      expect(column.dataType).toBe("categorical");
      expect(column.allowedValues).toEqual(fixtureItemid?.allowedValues);
      const map = (changes[1] as { value: ValueMap }).value;
      expect(map).toMatchObject({
        name: "itemidCodes",
        target: "CodeableConcept",
        review: { status: "draft" },
      });
      expect(map.entries).toHaveLength(46);
    },
    SLOW,
  );

  it(
    "keeps a table of thousands of codes usable: only the visible rows are drawn",
    async () => {
      renderPanel(bareProject());
      const lines = [
        "itemid,label",
        ...Array.from({ length: 5000 }, (_, i) => `${String(60000 + i)},Item ${String(i)}`),
      ];
      const dialog = await toCodes(new File([lines.join("\n")], "items.csv", { type: "text/csv" }));
      expect(within(dialog).getByText("5000 codes")).toBeTruthy();
      const list = within(dialog).getByRole("list", { name: "Codes of the file" });
      expect(within(list).getAllByRole("listitem").length).toBeLessThan(40);
    },
    SLOW,
  );
});
