import { MantineProvider } from "@mantine/core";
import { isProjectFile, type ProjectFile } from "@cindermed/model";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import motuProject from "../../../../fixtures/fml-examples/motu/project.json";
import { MappingGrid } from "../grid/MappingGrid";
import { createI18n } from "../i18n";
import { blobAccess } from "../storage/file-access";
import { LocalFileStore } from "../storage/local-file-store";
import type { Loaded } from "../storage/project-store";
import { mockLayout } from "../test-layout";
import type { BrowserDefinitions } from "../validation/index-fetch";
import { syntheticDefinitions } from "../validation/synthetic-definitions";

const SLOW = 60_000;

let restore: (() => void) | undefined;
beforeEach(() => {
  restore = mockLayout(400);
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

/** MOTU without the reference from a fall to its stay (R-009). */
function withoutFallStay(): ProjectFile {
  const project = load(motuProject);
  for (const source of project.sources) delete source.sections;
  return { ...project, mappings: project.mappings.filter((m) => m.id !== "map_09") };
}

async function renderGrid(project: ProjectFile, definitions?: () => Promise<BrowserDefinitions>) {
  const store = new LocalFileStore(
    blobAccess({ name: "p.json", text: () => Promise.resolve(JSON.stringify(project)) }),
  );
  const loaded = await store.load();
  let latest: Loaded = loaded;
  function Harness() {
    const [state, setState] = useState(loaded);
    return (
      <MappingGrid
        project={state.project}
        versions={state.versions}
        store={store}
        onLoaded={(next) => {
          latest = next;
          setState(next);
        }}
        {...(definitions === undefined ? {} : { definitions })}
      />
    );
  }
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <Harness />
      </MantineProvider>
    </I18nextProvider>,
  );
  return { latest: () => latest };
}

describe("reference rows in the grid (F1, #33)", () => {
  it(
    "creates the MOTU reference from a fall to its stay through the relation (module 6 done-when, second half)",
    async () => {
      const user = userEvent.setup();
      const { latest } = await renderGrid(withoutFallStay());
      await user.click(screen.getByText("Fall"));
      await user.click(screen.getByRole("button", { name: "Add reference row" }));
      const dialog = await screen.findByRole("dialog", { name: /Reference row R-/ });
      // The table has one role: AdverseEvent[0] is chosen.
      expect(within(dialog).getByLabelText<HTMLSelectElement>("Role").value).toBe("ins_ae0");
      await user.type(within(dialog).getByLabelText(/^Element/), "encounter");
      await user.selectOptions(within(dialog).getByLabelText("Points to"), "ins_encounter0");
      // The only relation that provides the stay's id is proposed.
      expect(within(dialog).getByLabelText<HTMLSelectElement>(/^Relation/).value).toBe(
        "rel_fall_stay",
      );
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      const row = latest().project.mappings.at(-1);
      expect(row).toMatchObject({
        instanceId: "ins_ae0",
        path: "encounter",
        transform: { kind: "reference", targetInstanceId: "ins_encounter0", via: "rel_fall_stay" },
      });
      // The same row as the fixture's R-009, but for its id and code.
      const fixture = load(motuProject).mappings.find((m) => m.id === "map_09");
      expect({ ...row, id: "", code: "" }).toEqual({ ...fixture, id: "", code: "" });
    },
    SLOW,
  );

  it(
    "offers only the roles the element allows, and blocks a relation that misses the target's id",
    async () => {
      const user = userEvent.setup();
      const project = withoutFallStay();
      // A second relation Fall → HospitalStay on AnonymousID only: it misses AdmissionDate.
      project.sourceRelations = [
        ...(project.sourceRelations ?? []),
        {
          id: "rel_fall_stay_short",
          from: { sourceId: "src_fall", columnIds: ["col_f_id"] },
          to: { sourceId: "src_stay", columnIds: ["col_s_id"] },
        },
      ];
      await renderGrid(project, () =>
        Promise.resolve(syntheticDefinitions({ withReferences: true })),
      );
      await user.click(screen.getByText("Fall"));
      await user.click(screen.getByRole("button", { name: "Add reference row" }));
      const dialog = await screen.findByRole("dialog", { name: /Reference row R-/ });
      // AdverseEvent is not in the synthetic definitions: every role is offered, not checked.
      await user.type(within(dialog).getByLabelText(/^Element/), "encounter");
      expect(await within(dialog).findByText("target not checked")).toBeTruthy();
      await user.selectOptions(within(dialog).getByLabelText("Points to"), "ins_encounter0");
      // Two relations lead to HospitalStay, one reaches the stay's id: it is proposed.
      const via = within(dialog).getByLabelText<HTMLSelectElement>(/^Relation/);
      expect(via.value).toBe("rel_fall_stay");
      await user.selectOptions(via, "rel_fall_stay_short");
      expect(
        within(dialog).getByText(
          "The relation does not provide every column of the target's id rule.",
        ),
      ).toBeTruthy();
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      expect(within(dialog).getAllByText(/does not provide every column/)).toHaveLength(2);
    },
    SLOW,
  );

  it(
    "edits a reference row of the grid, and an automatic one becomes a row written by hand",
    async () => {
      const user = userEvent.setup();
      const { latest } = await renderGrid(withoutFallStay());
      await user.click(screen.getByText("Fall"));
      const grid = screen.getByRole("grid");
      // R-008: the automatic reference from the fall to its patient, last in the table's rows.
      const cell = within(grid).getAllByText(/→ Patient\[0\]/)[0];
      if (cell === undefined) throw new Error("no reference row");
      await user.click(cell);
      await user.keyboard("{Enter}");
      const dialog = await screen.findByRole("dialog", { name: "Reference row R-008" });
      expect(within(dialog).getByText(/becomes a row written by hand/)).toBeTruthy();
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      await waitFor(() => {
        expect(latest().project.mappings.find((m) => m.id === "map_08")?.transform).toEqual({
          kind: "reference",
          targetInstanceId: "ins_patient0",
          via: "rel_fall_patient",
        });
      });
    },
    SLOW,
  );
});
