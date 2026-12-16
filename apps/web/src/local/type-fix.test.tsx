/**
 * The one-click fix of TYPE_NEEDS_TRANSFORM (D7, #194), in the local mode with the synthetic R4
 * definitions: an integer column on a string element turns valid with one action; a boolean column
 * on valueCodeableConcept opens the transform editor on "Value map" with the matching maps first.
 */
import { MantineProvider } from "@mantine/core";
import type { ProjectFile, ValueMap } from "@cindermed/model";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../i18n";
import { mockLayout } from "../test-layout";
import type { Validator } from "../validation/use-validation";
import { syntheticDefinitions } from "../validation/synthetic-definitions";
import { validateAll } from "../validation/validate";
import { LocalApp } from "./LocalApp";

let restore: (() => void) | undefined;
beforeEach(() => {
  restore = mockLayout(600);
});
afterEach(() => {
  cleanup();
  restore?.();
});

const withDefinitions: Validator = (project) => validateAll(project, syntheticDefinitions());

const yesNo = (id: string, name: string, target: ValueMap["target"]): ValueMap => ({
  id,
  name,
  target,
  entries: [
    {
      sourceValue: "true",
      target: { system: "http://example.org/answers", code: "Y" },
      action: { kind: "use" },
    },
    {
      sourceValue: "false",
      target: { system: "http://example.org/answers", code: "N" },
      action: { kind: "use" },
    },
  ],
});

function observations(): ProjectFile {
  return {
    formatVersion: "1.4.0",
    project: {
      id: "prj_obs001",
      name: "Observations",
      fhirVersion: "4.0.1",
      canonicalBase: "https://cindermed.org/fhir/p",
    },
    sources: [
      {
        id: "src_obs001",
        name: "Visits",
        columns: [
          { id: "col_score1", name: "score", dataType: "integer" },
          { id: "col_flag01", name: "flag", dataType: "boolean" },
        ],
      },
    ],
    instances: [
      {
        id: "ins_obs001",
        resourceType: "Observation",
        index: 0,
        sourceId: "src_obs001",
        multiplicity: { kind: "perRow" },
      },
    ],
    mappings: [
      {
        id: "map_score1",
        code: "R-001",
        columnId: "col_score1",
        instanceId: "ins_obs001",
        path: "valueString",
        transform: { kind: "copy" },
      },
      {
        id: "map_flag01",
        code: "R-002",
        columnId: "col_flag01",
        instanceId: "ins_obs001",
        path: "valueCodeableConcept",
        transform: { kind: "copy" },
      },
    ],
    valueMaps: [
      yesNo("vm_answer1", "answers", "Coding"),
      yesNo("vm_smoker1", "smoker", "CodeableConcept"),
      yesNo("vm_flags01", "flags", "CodeableConcept"),
    ],
  };
}

const TRANSFORM = 5;

async function openProject() {
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <LocalApp download={vi.fn()} validator={withDefinitions} />
      </MantineProvider>
    </I18nextProvider>,
  );
  await userEvent.upload(
    screen.getByTestId("file-input"),
    new File([JSON.stringify(observations())], "observations.json"),
  );
  return screen.findByRole("grid");
}

function transformCell(grid: HTMLElement, code: string): HTMLElement {
  const row = within(grid)
    .getAllByRole("row")
    .find((r) => within(r).queryByText(code) !== null);
  const cell = row === undefined ? undefined : within(row).getAllByRole("gridcell")[TRANSFORM];
  if (cell === undefined) throw new Error(`no transform cell on ${code}`);
  return cell;
}

describe("the one-click fix of TYPE_NEEDS_TRANSFORM (D7, #194)", () => {
  it("turns an integer column on a string element from red to valid with one action", async () => {
    const grid = await openProject();
    await waitFor(() => {
      expect(transformCell(grid, "R-001").getAttribute("data-severity")).toBe("error");
    });
    await userEvent.click(transformCell(grid, "R-001"));
    const details = screen.getByTestId("cell-details");
    expect(details.textContent).toContain("TYPE_NEEDS_TRANSFORM");
    await userEvent.click(within(details).getByRole("button", { name: "Convert to string" }));
    await waitFor(() => {
      expect(transformCell(grid, "R-001").getAttribute("data-severity")).toBeNull();
    });
    expect(transformCell(grid, "R-001").textContent).toBe("Conversion");
  });

  it("opens the transform editor on a value map, with the maps of the element's type first", async () => {
    const grid = await openProject();
    await waitFor(() => {
      expect(transformCell(grid, "R-002").getAttribute("data-severity")).toBe("error");
    });
    await userEvent.click(transformCell(grid, "R-002"));
    const details = screen.getByTestId("cell-details");
    await userEvent.click(
      within(details).getByRole("button", { name: "Choose a value map to CodeableConcept…" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole<HTMLSelectElement>("combobox", { name: "Transform" }).value,
    ).toBe("valueMap");
    const options = within(
      within(dialog).getByRole<HTMLSelectElement>("combobox", { name: /^Value map/ }),
    )
      .getAllByRole<HTMLOptionElement>("option")
      .map((o) => o.value);
    // Two maps give a CodeableConcept: the mapper chooses; the Coding map comes after them.
    expect(options).toEqual(["", "vm_flags01", "vm_smoker1", "vm_answer1"]);
  });
});
