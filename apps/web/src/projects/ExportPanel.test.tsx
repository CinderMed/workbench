import { MantineProvider } from "@mantine/core";
import { type ProjectFile, type ValidationResult, isProjectFile } from "@cindermed/model";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import metastraProject from "../../../../fixtures/fml-examples/metastra/project.json";
import { ApiError, type Role, type ServerIssues, type Verification } from "../api/client";
import { createI18n } from "../i18n";
import { fakeServer } from "../test-support/fake-server";
import { ExportPanel } from "./ExportPanel";

afterEach(cleanup);

const project = ((): ProjectFile => {
  const copy = JSON.parse(JSON.stringify(metastraProject)) as unknown;
  if (!isProjectFile(copy)) throw new Error("not a project");
  return copy;
})();
const row = project.mappings[0];
if (row === undefined) throw new Error("fixture changed");

const error: ValidationResult = {
  severity: "error",
  code: "FHIR_TYPE_MISMATCH",
  objectKind: "mapping",
  id: row.id,
  field: "path",
  message: "The column's type does not fit the element.",
};
const clean: ServerIssues = {
  results: [],
  fhir: { kind: "checked", fhirVersion: "4.0.1" },
  errors: 0,
  warnings: 0,
};
const withError: ServerIssues = { ...clean, results: [error], errors: 1 };
const passed: Verification = {
  ok: true,
  package: { name: "metastra-mapping", version: "1.2.3" },
  grammar: { commit: "8bb04b4", result: "passed" },
  tables: [{ source: "FirstOverview", creates: ["Patient[0]", "Observation[0] · axial pain"] }],
  results: [],
};

const withFml: Verification = {
  ...passed,
  tables: [
    {
      source: "FirstOverview",
      creates: ["Patient[0]"],
      fml: `group FirstOverview(source src : Row, target tgt : Bundle) {\n  src.x as v -> tgt.y = v "${row.code}";\n}\n`,
      rules: [{ from: 2, to: 2, rule: row.code, mappingId: row.id }],
    },
  ],
};

function setup(
  issues: ServerIssues,
  role: Role = "owner",
  focus?: { mappingId: string; nonce: number },
) {
  const { api } = fakeServer(project);
  vi.mocked(api.issues).mockResolvedValue(issues);
  vi.mocked(api.verify).mockResolvedValue(passed);
  vi.mocked(api.exportFile).mockImplementation((_p, request) =>
    Promise.resolve({ name: `file.${request.format}`, data: new Blob(["x"]) }),
  );
  const onGoTo = vi.fn();
  const save = vi.fn();
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <ExportPanel
          api={api}
          projectId="prj_metastra"
          project={project}
          role={role}
          onGoTo={onGoTo}
          save={save}
          focus={focus}
        />
      </MantineProvider>
    </I18nextProvider>,
  );
  return { api, onGoTo, save, user: userEvent.setup() };
}

describe("the Export page (#277)", () => {
  it("shows the server's validation, verifies the FML and downloads the package", async () => {
    const { api, save, user } = setup(clean);
    const summary = await screen.findByTestId("export-summary");
    expect(summary.textContent).toContain("0 errors");
    expect(summary.textContent).toContain("FHIR 4.0.1");

    await user.type(screen.getByLabelText("Package version"), "1.2.3");
    await user.click(screen.getByRole("button", { name: "Verify FML" }));
    expect(api.verify).toHaveBeenCalledWith("prj_metastra", "1.2.3");
    expect(
      await screen.findByText("The FML of version 1.2.3 passes the grammar check"),
    ).toBeTruthy();
    const tables = screen.getByRole("table", { name: "Maps by table" });
    expect(within(tables).getByText("FirstOverview")).toBeTruthy();
    expect(within(tables).getByText("Patient[0], Observation[0] · axial pain")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Download FML package" }));
    expect(api.exportFile).toHaveBeenCalledWith("prj_metastra", {
      format: "fml",
      packageVersion: "1.2.3",
    });
    await waitFor(() => {
      expect(save).toHaveBeenCalledWith("file.fml", expect.any(Blob));
    });
  });

  it("blocks the FML package while the project has errors, and links each finding to the grid", async () => {
    const { api, onGoTo, save, user } = setup(withError);
    const summary = await screen.findByTestId("export-summary");
    expect(summary.textContent).toContain("1 error");
    expect(
      screen.getByRole("button", { name: "Download FML package" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(screen.getByText(/Fix 1 error first/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /Go to the cell of/ }));
    expect(onGoTo).toHaveBeenCalledWith(
      expect.objectContaining({ sourceId: project.sources[0].id, column: "element" }),
    );

    // The mapping table and the project file are still written.
    await user.click(screen.getByRole("radio", { name: "Semicolon" }));
    await user.click(screen.getByRole("button", { name: "Mapping table (CSV)" }));
    expect(api.exportFile).toHaveBeenCalledWith("prj_metastra", { format: "csv", delimiter: ";" });
    await user.click(screen.getByRole("button", { name: "Mapping table (Excel)" }));
    await user.click(screen.getByRole("button", { name: "Project file (JSON)" }));
    await waitFor(() => {
      expect(save.mock.calls.map(([name]) => name as string)).toEqual([
        "file.csv",
        "file.xlsx",
        "file.json",
      ]);
    });
  });

  it("shows a blocked verification with its errors", async () => {
    const { api, user } = setup(withError);
    vi.mocked(api.verify).mockResolvedValue({ ok: false, results: [error] });
    await screen.findByTestId("export-summary");
    await user.click(screen.getByRole("button", { name: "Verify FML" }));
    expect(await screen.findByText("Blocked by 1 error")).toBeTruthy();
    expect(api.verify).toHaveBeenCalledWith("prj_metastra", undefined);
  });

  it("refuses a package version that is not semantic", async () => {
    const { api, user } = setup(clean);
    await screen.findByTestId("export-summary");
    await user.type(screen.getByLabelText("Package version"), "v1");
    expect(screen.getByText("Use a version such as 1.0.0 or 1.0.0-beta.1.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Verify FML" }).hasAttribute("disabled")).toBe(true);
    expect(
      screen.getByRole("button", { name: "Download FML package" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(api.verify).not.toHaveBeenCalled();
  });

  it("shows a refused export with the server's results", async () => {
    const { api, user } = setup(clean);
    vi.mocked(api.exportFile).mockRejectedValue(
      new ApiError({
        code: "export-blocked",
        status: 422,
        title: "The project has errors",
        detail: "Fix the errors in the results before verifying or exporting the FML package.",
        results: [error],
      }),
    );
    await screen.findByTestId("export-summary");
    await user.click(screen.getByRole("button", { name: "Download FML package" }));
    expect(await screen.findByText(/The export failed: Fix the errors/)).toBeTruthy();
    expect(screen.getByText("FHIR_TYPE_MISMATCH")).toBeTruthy();
  });

  it("shows only the validation to a viewer", async () => {
    setup(clean, "viewer");
    await screen.findByTestId("export-summary");
    expect(
      screen.getByText("Your role (Viewer) can read the project but not verify or export it."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Verify FML" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Download FML package" })).toBeNull();
  });

  it("says when the server cannot check the project", async () => {
    const { api } = setup(clean);
    vi.mocked(api.issues).mockRejectedValue(new Error("offline"));
    // The first check already ran with the default answer; a new render reads the failure.
    cleanup();
    render(
      <I18nextProvider i18n={createI18n()}>
        <MantineProvider>
          <ExportPanel
            api={api}
            projectId="prj_metastra"
            project={project}
            role="owner"
            onGoTo={vi.fn()}
            save={vi.fn()}
          />
        </MantineProvider>
      </I18nextProvider>,
    );
    expect(await screen.findByText("The project could not be checked: offline")).toBeTruthy();
  });

  it("shows the FML view to owners and engineers after a verification, linked to the grid (G6)", async () => {
    const { api, onGoTo, user } = setup(clean, "engineer");
    vi.mocked(api.verify).mockResolvedValue(withFml);
    await screen.findByTestId("export-summary");
    expect(screen.getByText("Verify the FML to see the generated maps.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Verify FML" }));
    expect(await screen.findByLabelText("FML map of table FirstOverview")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: `Show row ${row.code} in the grid` }));
    expect(onGoTo).toHaveBeenCalledWith(
      expect.objectContaining({ sourceId: project.sources[0].id, column: "code" }),
    );
  });

  it("has no FML view for the other roles", async () => {
    const { api, user } = setup(clean, "reviewer");
    vi.mocked(api.verify).mockResolvedValue(passed);
    await screen.findByTestId("export-summary");
    await user.click(screen.getByRole("button", { name: "Verify FML" }));
    await screen.findByText("The FML of version 1.2.3 passes the grammar check");
    expect(screen.queryByText("FML view")).toBeNull();
  });

  it("verifies at once when a row's FML is asked for from the grid", async () => {
    const { api } = setup(clean, "owner", { mappingId: row.id, nonce: 1 });
    vi.mocked(api.verify).mockResolvedValue(withFml);
    const pre = await screen.findByLabelText("FML map of table FirstOverview");
    expect(api.verify).toHaveBeenCalledTimes(1);
    expect(pre.querySelector("[data-highlighted='true']")?.getAttribute("data-line")).toBe("2");
  });
});
