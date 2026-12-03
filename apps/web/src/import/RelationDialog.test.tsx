import { type ProjectFile, applyChanges } from "@cindermed/model";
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

const SLOW = 60_000;

let restore: (() => void) | undefined;
beforeEach(() => {
  restore = mockLayout(260);
});
afterEach(() => {
  cleanup();
  restore?.();
});

const fixture = () => structuredClone(motu) as unknown as ProjectFile;
const withoutRelations = (): ProjectFile => ({ ...fixture(), sourceRelations: [] });

let lastId = 0;
const newId = (kind: string) => `${kind}_${String((lastId += 1)).padStart(4, "0")}`;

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

/** Declares a relation from the Source tab, with the pairs the dialog proposes. */
async function declare(from: string, to: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Add a relation" }));
  const dialog = await screen.findByRole("dialog", { name: "New relation between tables" });
  const tables = (label: string) => within(dialog).getByRole("combobox", { name: label });
  const id = (name: string) => fixture().sources.find((s) => s.name === name)?.id ?? "";
  await user.selectOptions(tables("Table that points"), id(from));
  await user.selectOptions(tables("Table pointed to"), id(to));
  await user.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
  });
}

describe("relations between tables in the Source tab", () => {
  it(
    "declares the MOTU relations from the UI (module 6 done-when, first half)",
    async () => {
      const last = renderPanel(withoutRelations());
      expect(screen.getByText(/No relation yet/)).toBeTruthy();
      await declare("HospitalStay", "MotuPatient");
      await declare("Fall", "MotuPatient");
      await declare("Fall", "HospitalStay");

      // The relations are the fixture's, but for the new ids.
      const ids = ["rel_stay_patient", "rel_fall_patient", "rel_fall_stay"];
      const relations = (last().sourceRelations ?? []).map((r, i) => ({ ...r, id: ids[i] }));
      expect(relations).toEqual(fixture().sourceRelations);
      expect(screen.getByText("3 relations between tables")).toBeTruthy();
      const list = screen.getByRole("table", { name: "Relations between tables" });
      expect(within(list).getByText("Fall (AnonymousID, AdmissionDate)")).toBeTruthy();
    },
    SLOW,
  );

  it(
    "blocks two columns of different types and names the roles a relation cannot reach",
    async () => {
      const user = userEvent.setup();
      renderPanel(withoutRelations());
      await user.click(screen.getByRole("button", { name: "Add a relation" }));
      const dialog = await screen.findByRole("dialog");
      await user.selectOptions(
        within(dialog).getByRole("combobox", { name: "Table that points" }),
        "src_fall",
      );
      // MotuPatient → HospitalStay is proposed (key AnonymousID + AdmissionDate): keep only the first.
      await user.click(within(dialog).getByRole("button", { name: "Remove pair 2" }));
      expect(
        within(dialog).getByText(/The ids of Encounter\[0\] use columns of HospitalStay/),
      ).toBeTruthy();
      await user.selectOptions(
        within(dialog).getByRole("combobox", { name: "Column 1 of the table that points" }),
        "col_f_date",
      );
      expect(within(dialog).getByText(/different types/)).toBeTruthy();
      expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(
        true,
      );
    },
    SLOW,
  );

  it(
    "edits a used relation's rows and deletes it, warning about its references",
    async () => {
      const user = userEvent.setup();
      const last = renderPanel(fixture());
      const list = screen.getByRole("table", { name: "Relations between tables" });
      expect(within(list).getAllByText("1 reference")).toHaveLength(3);

      await user.click(
        screen.getByRole("button", { name: "Actions on relation Fall → HospitalStay" }),
      );
      await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
      const dialog = await screen.findByRole("dialog", { name: "Relation between tables" });
      expect(within(dialog).getByText(/1 reference uses this relation/)).toBeTruthy();
      await user.click(within(dialog).getByRole("radio", { name: "One to one" }));
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      await waitFor(() => {
        expect(last().sourceRelations?.find((r) => r.id === "rel_fall_stay")?.cardinality).toBe(
          "oneToOne",
        );
      });

      await user.click(
        screen.getByRole("button", { name: "Actions on relation Fall → HospitalStay" }),
      );
      await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
      const confirm = await screen.findByRole("dialog", { name: "Delete the relation" });
      expect(within(confirm).getByText(/1 reference uses this relation: it stays/)).toBeTruthy();
      await user.click(within(confirm).getByRole("button", { name: "Delete" }));
      await waitFor(() => {
        expect(last().sourceRelations?.map((r) => r.id)).toEqual([
          "rel_stay_patient",
          "rel_fall_patient",
        ]);
      });
    },
    SLOW,
  );

  it("needs two tables before a relation", () => {
    const one = fixture();
    renderPanel({ ...one, sources: [one.sources[0]], sourceRelations: [] });
    expect(screen.queryByRole("button", { name: "Add a relation" })).toBeNull();
    expect(screen.getByText(/import another table first/)).toBeTruthy();
  });
});
