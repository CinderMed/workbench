import { MantineProvider } from "@mantine/core";
import { type ProjectFile, type ValueMap, isProjectFile } from "@cindermed/model";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import metastraProject from "../../../../fixtures/fml-examples/metastra/project.json";
import type { FoundCode } from "../api/client";
import { createI18n } from "../i18n";
import type { StoreChange } from "../storage/project-store";
import { mockLayout } from "../test-layout";
import type { CodeSearch } from "./CodeSearchPanel";
import { ValueMapEditor } from "./ValueMapEditor";

let restore: (() => void) | undefined;
beforeEach(() => {
  restore = mockLayout(1600);
});
afterEach(() => {
  cleanup();
  restore?.();
});

const project = (): ProjectFile => {
  const copy = JSON.parse(JSON.stringify(metastraProject)) as unknown;
  if (!isProjectFile(copy)) throw new Error("not a project");
  return copy;
};

const mapNamed = (p: ProjectFile, name: string): ValueMap => {
  const found = p.valueMaps.find((v) => v.name === name);
  if (found === undefined) throw new Error(`no value map ${name}`);
  return found;
};

/** Synthetic codes, as the server returns them. */
const FOUND: FoundCode[] = [
  { system: "http://loinc.org", code: "LA6111-4", display: "Zero" },
  { system: "http://loinc.org", code: "LA6112-2", display: "One" },
];

function edit(name: string, codeSearch?: CodeSearch, change?: (p: ProjectFile) => void) {
  const p = project();
  change?.(p);
  const onSave = vi.fn<(changes: StoreChange[]) => Promise<string | undefined>>(() =>
    Promise.resolve(undefined),
  );
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <ValueMapEditor
          project={p}
          versions={new Map()}
          valueMap={mapNamed(p, name)}
          newId={() => "vm_new"}
          onSave={onSave}
          onClose={() => undefined}
          codeSearch={codeSearch}
        />
      </MantineProvider>
    </I18nextProvider>,
  );
  return onSave;
}

const savedMap = (onSave: ReturnType<typeof edit>): ValueMap => {
  const change = onSave.mock.calls.at(-1)?.[0][0];
  if (change === undefined || !("value" in change)) throw new Error("nothing saved");
  return change.value as ValueMap;
};

describe("the code search of the value map editor (E2)", () => {
  it("assigns a code found by the search to the selected entry, as not typed by hand", async () => {
    const search = vi.fn<CodeSearch["search"]>(() => Promise.resolve(FOUND));
    const onSave = edit("painLevel", { systems: ["http://loinc.org"], search });
    const panel = await screen.findByRole("search", { name: "Search codes" });
    expect(within(panel).getByText("Select an entry to assign a code to it.")).toBeDefined();

    await userEvent.click(screen.getByRole("textbox", { name: "Code 1" }));
    expect(within(panel).getByText("A code goes to entry 1.")).toBeDefined();
    await userEvent.type(
      within(panel).getByRole("textbox", { name: "Text or code in http://loinc.org" }),
      "zero",
    );
    await userEvent.click(within(panel).getByRole("button", { name: "Search" }));
    expect(search).toHaveBeenCalledWith("zero", "http://loinc.org");
    await userEvent.click(
      await within(panel).findByRole("button", { name: "Assign LA6111-4 to entry 1" }),
    );
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Code 1" }).value).toBe(
      "LA6111-4",
    );

    await userEvent.click(screen.getByRole("button", { name: "Save value map" }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalled();
    });
    const [first, second] = savedMap(onSave).entries;
    // Found by the search: verified on save by the server (E4), never "manual".
    expect(first.target).toEqual({ system: "http://loinc.org", code: "LA6111-4", display: "Zero" });
    // The other entries stay exactly as they were.
    expect(second).toEqual(mapNamed(project(), "painLevel").entries[1]);
  });

  it("says when nothing is found, or when the search is not available", async () => {
    const search = vi
      .fn<CodeSearch["search"]>()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("terminology-unavailable"));
    edit("painLevel", { systems: ["http://loinc.org"], search });
    const panel = await screen.findByRole("search", { name: "Search codes" });
    const text = within(panel).getByRole("textbox", { name: "Text or code in http://loinc.org" });
    await userEvent.type(text, "x");
    await userEvent.click(within(panel).getByRole("button", { name: "Search" }));
    expect(within(panel).getByRole("alert").textContent).toBe("Type at least 2 characters.");
    expect(search).not.toHaveBeenCalled();

    await userEvent.type(text, "yz");
    await userEvent.click(within(panel).getByRole("button", { name: "Search" }));
    expect(await within(panel).findByText("No codes found.")).toBeDefined();
    await userEvent.click(within(panel).getByRole("button", { name: "Search" }));
    expect((await within(panel).findByRole("alert")).textContent).toMatch(/not available now/);
  });

  it("is not there without a terminology service, nor for a map of plain values", async () => {
    edit("painLevel");
    await screen.findByRole("list", { name: "Entries" });
    expect(screen.queryByRole("search")).toBeNull();
    cleanup();

    edit("administrativeGender", {
      systems: ["http://loinc.org"],
      search: () => Promise.resolve([]),
    });
    await screen.findByRole("list", { name: "Entries" });
    expect(screen.queryByRole("search")).toBeNull();
  });
});

describe("the check of saved codes in the value map editor (E4)", () => {
  it("shows what the terminology server said of each saved code, until it is changed", async () => {
    edit("painLevel", undefined, (p) => {
      const [first, second, third] = mapNamed(p, "painLevel").entries;
      if (second === undefined || third === undefined) throw new Error("fixture changed");
      first.target = {
        system: "http://loinc.org",
        code: "LA6111-4",
        display: "None",
        verification: { status: "displayMismatch", serverDisplay: "Zero" },
      };
      second.target = {
        system: "http://loinc.org",
        code: "LA6112-2",
        verification: { status: "verified" },
      };
      third.target = {
        system: "http://loinc.org",
        code: "0000-0",
        verification: { status: "notFound" },
      };
    });
    await screen.findByRole("list", { name: "Entries" });
    const mark = (label: string) => screen.getByRole("img", { name: label });
    expect(mark("Code 1: the display is not the terminology server's (Zero)")).toBeDefined();
    expect(mark("Code 2: verified by the terminology server")).toBeDefined();
    expect(mark("Code 3: the terminology server has no such code")).toBeDefined();
    expect(mark("Code 4: entered by hand, not checked")).toBeDefined();

    // A code changed in the editor is checked again when saved: its old result goes.
    await userEvent.type(screen.getByRole("textbox", { name: "Display 1" }), "!");
    expect(screen.queryByRole("img", { name: /^Code 1:/ })).toBeNull();
  });
});
