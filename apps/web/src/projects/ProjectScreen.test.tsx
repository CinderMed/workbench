import { MantineProvider } from "@mantine/core";
import { type ProjectFile, isProjectFile } from "@cindermed/model";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import metastraProject from "../../../../fixtures/fml-examples/metastra/project.json";
import { createI18n } from "../i18n";
import { mockLayout } from "../test-layout";
import { fakeServer } from "../test-support/fake-server";
import type { Validator } from "../validation/use-validation";
import { validateAll } from "../validation/validate";
import { ProjectScreen } from "./ProjectScreen";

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
  for (const source of copy.sources) delete source.sections;
  return copy;
};
const withoutDefinitions: Validator = (p) =>
  validateAll(p, { message: "no definitions in this test" });

function renderScreen(server: ReturnType<typeof fakeServer>) {
  const onBack = vi.fn();
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <ProjectScreen
          api={server.api}
          projectId="prj_metastra"
          validator={withoutDefinitions}
          onBack={onBack}
        />
      </MantineProvider>
    </I18nextProvider>,
  );
  return { onBack };
}

/** Edits the first row's Element in the grid: three cells right, Enter, the path, Enter. */
async function editFirstElement(path: string) {
  const user = userEvent.setup();
  const grid = await screen.findByRole("grid");
  grid.focus();
  await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{Enter}");
  const input = within(grid).getByRole("textbox", { name: "Element" });
  await user.clear(input);
  await user.type(input, `${path}{Enter}`);
}

const project = load(metastraProject);
const first = project.mappings.find((m) => m.columnId === project.sources[0].columns[0].id);
if (first === undefined) throw new Error("fixture changed");

describe("a project in the signed-in app (#221)", () => {
  it("opens the project in the grid and saves an edit through the API", async () => {
    const server = fakeServer(project);
    const { onBack } = renderScreen(server);
    expect(await screen.findByRole("heading", { name: "Metastra" })).toBeTruthy();
    // The comments of the signed-in app have their own tab (A6).
    await userEvent.click(screen.getByRole("tab", { name: "Comments" }));
    expect(await screen.findByText("No comments here.")).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: "Grid" }));
    await editFirstElement("note.text");
    await waitFor(() => {
      expect(server.project().mappings.find((m) => m.id === first.id)?.path).toBe("note.text");
    });
    expect(server.version("mapping", first.id)).toBe("2");
    expect(server.api.batch).toHaveBeenCalledWith("prj_metastra", [
      expect.objectContaining({ op: "update", kind: "mapping", id: first.id, readVersion: "1" }),
    ]);
    await userEvent.click(screen.getByRole("button", { name: "← Projects" }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("compares a conflict and keeps mine on top of theirs", async () => {
    const server = fakeServer(project);
    renderScreen(server);
    await screen.findByRole("grid");
    server.editRow(first.id, { path: "identifier.value" });
    await editFirstElement("note.text");
    const dialog = await screen.findByRole("dialog", { name: "Changed by someone else" });
    const table = within(dialog).getByRole("table", { name: `mapping ${first.id}` });
    expect(within(table).getByText("path")).toBeTruthy();
    expect(within(table).getByText('"note.text"')).toBeTruthy();
    expect(within(table).getByText('"identifier.value"')).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Keep mine" }));
    await waitFor(() => {
      expect(server.project().mappings.find((m) => m.id === first.id)?.path).toBe("note.text");
    });
    expect(server.version("mapping", first.id)).toBe("3");
  });

  it("keeps theirs when chosen, and the grid shows it", async () => {
    const server = fakeServer(project);
    renderScreen(server);
    const grid = await screen.findByRole("grid");
    server.editRow(first.id, { path: "identifier.value" });
    await editFirstElement("note.text");
    const dialog = await screen.findByRole("dialog", { name: "Changed by someone else" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Keep theirs" }));
    await waitFor(() => {
      expect(within(grid).getAllByText("identifier.value").length).toBeGreaterThan(0);
    });
    expect(server.project().mappings.find((m) => m.id === first.id)?.path).toBe("identifier.value");
    expect(server.version("mapping", first.id)).toBe("2");
  });

  it("says when the project cannot be opened", async () => {
    const server = fakeServer(project);
    vi.mocked(server.api.loadProject).mockRejectedValueOnce(new Error("no project prj_metastra"));
    renderScreen(server);
    expect(
      await screen.findByText("The project could not be opened: no project prj_metastra"),
    ).toBeTruthy();
  });
});
