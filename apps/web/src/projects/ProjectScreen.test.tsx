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
  const onOpened = vi.fn();
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <ProjectScreen
          api={server.api}
          projectId="prj_metastra"
          validator={withoutDefinitions}
          onOpened={onOpened}
        />
      </MantineProvider>
    </I18nextProvider>,
  );
  return { onOpened };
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
    const { onOpened } = renderScreen(server);
    // The header shows the project's name, FHIR version and source (#239).
    await waitFor(() => {
      expect(onOpened).toHaveBeenLastCalledWith({
        name: "Metastra",
        fhirVersion: project.project.fhirVersion,
        tables: project.sources.length,
        columns: project.sources.reduce((n, s) => n + s.columns.length, 0),
        ...(project.sources.length === 1 && project.sources[0].import?.fileName !== undefined
          ? { file: project.sources[0].import.fileName }
          : {}),
      });
    });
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

  it("shows the active row's details and comments, and adds a comment (#239)", async () => {
    const server = fakeServer(project);
    const comment = {
      id: "cmt_1",
      target: { kind: "mapping" as const, id: first.id },
      version: "1",
      author: "Laura M.",
      createdAt: "2026-11-30T10:00:00Z",
      text: "Should we check the code?",
    };
    vi.mocked(server.api.comments).mockResolvedValue([comment]);
    vi.mocked(server.api.addComment).mockImplementation((_p, c) =>
      Promise.resolve({ ...comment, id: "cmt_2", text: c.text, author: "Ada" }),
    );
    renderScreen(server);
    const grid = await screen.findByRole("grid");
    // The counters above the grid and the count of comments in the row's last cell.
    expect(await screen.findByText(/^\d+ approved$/)).toBeTruthy();
    expect(screen.getByText(/^\d+ to review$/)).toBeTruthy();
    const line = within(grid).getByText(first.code).closest('[role="row"]');
    if (!(line instanceof HTMLElement)) throw new Error("no row");
    await waitFor(() => {
      expect(within(line).getAllByRole("gridcell").at(-1)?.textContent).toBe("1");
    });

    await userEvent.click(within(line).getByText(first.code));
    const panel = await screen.findByRole("complementary", {
      name: `Details of row ${first.code}`,
    });
    expect(within(panel).getByText(first.path)).toBeTruthy();
    expect(within(panel).getByText("Should we check the code?")).toBeTruthy();
    expect(within(panel).getByText("Laura M.")).toBeTruthy();

    vi.mocked(server.api.comments).mockResolvedValue([
      comment,
      { ...comment, id: "cmt_2", text: "Checked.", author: "Ada" },
    ]);
    await userEvent.type(within(panel).getByLabelText("Comment on this row"), "Checked.");
    await userEvent.click(within(panel).getByRole("button", { name: "Comment" }));
    expect(await within(panel).findByText("Checked.")).toBeTruthy();
    expect(server.api.addComment).toHaveBeenCalledWith("prj_metastra", {
      target: { kind: "mapping", id: first.id },
      text: "Checked.",
    });
    await waitFor(() => {
      expect(within(line).getAllByRole("gridcell").at(-1)?.textContent).toBe("2");
    });
  });

  it("searches codes in the value map editor through the API when the server has the service (E2)", async () => {
    const server = fakeServer(project);
    vi.mocked(server.api.terminology).mockResolvedValue({
      search: true,
      systems: ["http://loinc.org"],
    });
    vi.mocked(server.api.searchCodes).mockResolvedValue([
      { system: "http://loinc.org", code: "LA6111-4", display: "Zero" },
    ]);
    renderScreen(server);
    await userEvent.click(await screen.findByRole("tab", { name: /^Value maps/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Actions of painLevel" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const panel = await screen.findByRole("search", { name: "Search codes" });
    await userEvent.type(within(panel).getByRole("textbox", { name: /^Text or code/ }), "zero");
    await userEvent.click(within(panel).getByRole("button", { name: "Search" }));
    expect(await within(panel).findByText("LA6111-4")).toBeTruthy();
    expect(server.api.searchCodes).toHaveBeenCalledWith("zero", "http://loinc.org");
  });

  it("has no code search when the server has no terminology service (E2)", async () => {
    renderScreen(fakeServer(project));
    await userEvent.click(await screen.findByRole("tab", { name: /^Value maps/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Actions of painLevel" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    await screen.findByRole("list", { name: "Entries" });
    expect(screen.queryByRole("search")).toBeNull();
  });

  it("has an Export page whose findings open their cell in the grid (#277)", async () => {
    const server = fakeServer(project);
    vi.mocked(server.api.me).mockResolvedValue({
      user: { id: "u1", name: "Ada", email: "ada@example.org" },
      projects: [{ id: "prj_metastra", name: "Metastra", role: "owner" }],
    });
    vi.mocked(server.api.issues).mockResolvedValue({
      results: [
        {
          severity: "error",
          code: "FHIR_TYPE_MISMATCH",
          objectKind: "mapping",
          id: first.id,
          field: "path",
          message: "The column's type does not fit the element.",
        },
      ],
      fhir: { kind: "checked", fhirVersion: "4.0.1" },
      errors: 1,
      warnings: 0,
    });
    renderScreen(server);
    await userEvent.click(await screen.findByRole("tab", { name: "Export" }));
    expect(await screen.findByRole("button", { name: "Download FML package" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Go to the cell of/ }));
    expect(screen.getByRole("tab", { name: "Grid" }).getAttribute("aria-selected")).toBe("true");
    expect(await screen.findByRole("grid")).toBeTruthy();
  });

  it("links a row to its rules in the FML view, for the roles that may see it (G6)", async () => {
    const server = fakeServer(project);
    vi.mocked(server.api.me).mockResolvedValue({
      user: { id: "u1", name: "Ada", email: "ada@example.org" },
      projects: [{ id: "prj_metastra", name: "Metastra", role: "engineer" }],
    });
    vi.mocked(server.api.verify).mockResolvedValue({
      ok: true,
      package: { name: "metastra-mapping", version: "0.0.0-dev.1" },
      grammar: { commit: "8bb04b4", result: "passed" },
      results: [],
      tables: [
        {
          source: "FirstOverview",
          creates: ["Patient[0]"],
          fml: `group G(source src : Row, target tgt : Bundle) {\n  src.a as v -> tgt.b = v "${first.code}";\n}\n`,
          rules: [{ from: 2, to: 2, rule: first.code, mappingId: first.id }],
        },
      ],
    });
    renderScreen(server);
    const grid = await screen.findByRole("grid");
    await waitFor(() => {
      expect(server.api.me).toHaveBeenCalled();
    });
    await userEvent.click(within(grid).getByText(first.code));
    const panel = await screen.findByRole("complementary", {
      name: `Details of row ${first.code}`,
    });
    await userEvent.click(await within(panel).findByRole("button", { name: "Show its FML" }));
    expect(screen.getByRole("tab", { name: "Export" }).getAttribute("aria-selected")).toBe("true");
    const pre = await screen.findByLabelText("FML map of table FirstOverview");
    expect(pre.querySelector("[data-highlighted='true']")?.getAttribute("data-line")).toBe("2");
    // And back: the row's code in the FML shows it in the grid.
    await userEvent.click(
      screen.getByRole("button", { name: `Show row ${first.code} in the grid` }),
    );
    expect(screen.getByRole("tab", { name: "Grid" }).getAttribute("aria-selected")).toBe("true");
  });

  it("has no FML link in the row details for a mapper", async () => {
    const server = fakeServer(project);
    vi.mocked(server.api.me).mockResolvedValue({
      user: { id: "u1", name: "Ada", email: "ada@example.org" },
      projects: [{ id: "prj_metastra", name: "Metastra", role: "mapper" }],
    });
    renderScreen(server);
    const grid = await screen.findByRole("grid");
    await waitFor(() => {
      expect(server.api.me).toHaveBeenCalled();
    });
    await userEvent.click(within(grid).getByText(first.code));
    const panel = await screen.findByRole("complementary", {
      name: `Details of row ${first.code}`,
    });
    expect(within(panel).queryByRole("button", { name: "Show its FML" })).toBeNull();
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
