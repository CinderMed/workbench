/**
 * The "done when" of module 8 (specification, "Incremental module plan"; v0.9.0), the part in the
 * signed-in app's browser:
 *
 * - a map of more than 1,000 entries is imported from a CSV file into a value map, and the values
 *   it does not cover are marked absent in one action (E1b);
 * - a LOINC code is searched and assigned from the map (E2): the search runs through the real
 *   terminology adapters of @cindermed/terminology, answered by recorded synthetic responses, as
 *   the API runs it;
 * - the saved map covers every allowed value: no value map finding is left.
 *
 * The other half, the display verified by the API when the map is saved (E4), runs on the API and
 * its database in apps/api/src/done-when-module-8.test.ts: apps/web never imports apps/api.
 */
import { MantineProvider } from "@mantine/core";
import { type ProjectFile, checkIntegrity } from "@cindermed/model";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOINC, terminologyFromConfig } from "../../../packages/terminology/src/index";
import { createI18n } from "./i18n";
import { ProjectScreen } from "./projects/ProjectScreen";
import { mockLayout } from "./test-layout";
import { fakeServer } from "./test-support/fake-server";
import type { Validator } from "./validation/use-validation";
import { validateAll } from "./validation/validate";

const SLOW = 300_000;
const RECORDINGS = resolve(import.meta.dirname, "../../../packages/terminology/src/recordings");
/** Allowed values of the lab item column: 1,500 synthetic item ids. */
const ITEMS = Array.from({ length: 1500 }, (_, i) => String(50000 + i));
/** The rows of the CSV file: 1,200 of them, each with a synthetic code. */
const IMPORTED = 1200;

let restore: (() => void) | undefined;
beforeEach(() => {
  restore = mockLayout(4000);
});
afterEach(() => {
  cleanup();
  restore?.();
});

/** A lab table whose item ids become Observation.code through a value map. */
function labProject(): ProjectFile {
  return {
    formatVersion: "1.5.0",
    project: {
      id: "prj_lab001",
      name: "Lab",
      fhirVersion: "4.0.1",
      canonicalBase: "https://cindermed.org/fhir/lab",
    },
    sources: [
      {
        id: "src_lab001",
        name: "labevents",
        columns: [
          {
            id: "col_item01",
            name: "itemid",
            dataType: "categorical",
            allowedValues: ITEMS.map((code) => ({ code })),
          },
        ],
      },
    ],
    instances: [
      {
        id: "ins_obs001",
        resourceType: "Observation",
        index: 0,
        sourceId: "src_lab001",
        multiplicity: { kind: "perRow" },
      },
    ],
    mappings: [
      {
        id: "map_item01",
        code: "R-001",
        columnId: "col_item01",
        instanceId: "ins_obs001",
        path: "code",
        transform: { kind: "valueMap", valueMapId: "vm_lab001" },
      },
    ],
    valueMaps: [
      {
        id: "vm_lab001",
        name: "labItems",
        target: "CodeableConcept",
        entries: [{ sourceValue: "50000", action: { kind: "absent" } }],
      },
    ],
  };
}

/** The search of the API, through the real adapters, on recorded BioPortal answers. */
function recordedSearch() {
  const search = readFileSync(join(RECORDINGS, "bioportal-search.json"), "utf8");
  const service = terminologyFromConfig({
    bioportalApiKey: "synthetic-test-key",
    fetch: (url) =>
      url.includes("/search?")
        ? Promise.resolve(new Response(search, { status: 200 }))
        : Promise.reject(new TypeError("fetch failed")),
  });
  if (service === undefined) throw new Error("no terminology service");
  return service;
}

const validator: Validator = (p) => validateAll(p, { message: "no definitions in this test" });

describe("module 8 done-when, in the browser (v0.9.0)", () => {
  it(
    "imports 1,200 entries from a CSV file, marks the rest absent and assigns a LOINC code found by the search",
    async () => {
      const user = userEvent.setup();
      const server = fakeServer(labProject());
      const service = recordedSearch();
      vi.mocked(server.api.terminology).mockResolvedValue({
        search: true,
        systems: [...service.systems],
      });
      vi.mocked(server.api.searchCodes).mockImplementation(async (text, system, limit) =>
        (await service.search(text, system, limit ?? 20)).results.map((c) => ({ ...c })),
      );
      render(
        <I18nextProvider i18n={createI18n()}>
          <MantineProvider>
            <ProjectScreen api={server.api} projectId="prj_lab001" validator={validator} />
          </MantineProvider>
        </I18nextProvider>,
      );

      await user.click(await screen.findByRole("tab", { name: "Value maps · 1" }));
      await user.click(screen.getByRole("button", { name: "Actions of labItems" }));
      await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
      const editor = await screen.findByRole("dialog", { name: "Value map labItems" });

      // E1b: 1,200 rows of a CSV file, one code system for all of them.
      await user.click(within(editor).getByRole("button", { name: "Import entries…" }));
      const dialog = await screen.findByRole("dialog", { name: "Import entries from a file" });
      const input = dialog.querySelector<HTMLInputElement>('input[type="file"]');
      if (input === null) throw new Error("no file input");
      const csv = [
        "itemid,label,loinc",
        ...ITEMS.slice(0, IMPORTED).map(
          (item, i) => `${item},Lab item ${item},${String(90000 + i)}-0`,
        ),
      ];
      await user.upload(input, new File([csv.join("\n")], "d_labitems.csv", { type: "text/csv" }));
      await user.type(await within(dialog).findByLabelText(/^Code system for every row/), LOINC);
      await user.click(within(dialog).getByRole("button", { name: "Import" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Import entries from a file" })).toBeNull();
      });

      // The 300 values the file does not cover, absent in one action.
      expect(within(editor).getByText("300 allowed values have no entry")).toBeTruthy();
      await user.click(within(editor).getByRole("button", { name: "Mark them absent" }));
      expect(within(editor).queryByText(/allowed values? ha(s|ve) no entry/)).toBeNull();

      // E2: entry 1 (item 50000) gets the code the search finds.
      await user.type(within(editor).getByRole("textbox", { name: "Filter entries" }), "50000");
      await user.click(within(editor).getByRole("textbox", { name: "Code 1" }));
      const panel = within(editor).getByRole("search", { name: "Search codes" });
      await user.type(within(panel).getByRole("textbox", { name: /^Text or code/ }), "hemoglobin");
      await user.click(within(panel).getByRole("button", { name: "Search" }));
      await user.click(
        await within(panel).findByRole("button", { name: "Assign 718-7 to entry 1" }),
      );
      await user.click(within(editor).getByRole("button", { name: "Save value map" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Value map labItems" })).toBeNull();
      });

      const saved = server.project();
      const map = saved.valueMaps.find((v) => v.id === "vm_lab001");
      if (map === undefined) throw new Error("the map is gone");
      expect(map.entries).toHaveLength(ITEMS.length);
      const kinds = map.entries.map((e) => e.action.kind);
      expect(kinds.filter((k) => k === "use")).toHaveLength(IMPORTED);
      expect(kinds.filter((k) => k === "absent")).toHaveLength(ITEMS.length - IMPORTED);
      // Found by the search: the code and its display, saved without a check status, which the
      // API decides on save (E4).
      expect(map.entries[0]).toEqual({
        sourceValue: "50000",
        sourceLabel: "Lab item 50000",
        target: { system: LOINC, code: "718-7", display: "Hemoglobin [Mass/volume] in Blood" },
        action: { kind: "use" },
      });
      expect(map.entries[1]?.target).toEqual({ system: LOINC, code: "90001-0" });
      expect(checkIntegrity(saved).filter((r) => r.code.startsWith("VALUE_MAP_"))).toEqual([]);
    },
    SLOW,
  );
});
