import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ApiClient,
  ApiError,
  type FhirIndexInfo,
  type Role,
  type UploadedPackage,
} from "../api/client";
import { createI18n } from "../i18n";
import { PackagesPanel } from "./PackagesPanel";

afterEach(cleanup);

/** An API holding one project's settings and uploads in memory, as the API keeps them. */
function fakeApi(options: { indexFails?: boolean } = {}) {
  const state = {
    version: 1,
    packages: [{ name: "hl7.fhir.uv.ips", version: "1.1.0" }] as {
      name: string;
      version: string;
    }[],
    uploaded: [] as UploadedPackage[],
  };
  const sha = "a".repeat(64);
  const index = (): FhirIndexInfo => ({
    indexId: "b".repeat(64),
    fhirVersion: "4.0.1",
    packages: [
      { id: "hl7.fhir.r4.core", version: "4.0.1" },
      ...state.packages.map((p) => ({ id: p.name, version: p.version })),
    ],
    issues: [],
  });
  const updateSettings = vi.fn(
    (_p: string, change: Record<string, unknown>, readVersion: string) => {
      if (readVersion !== String(state.version))
        return Promise.reject(new ApiError({ code: "conflict", status: 409, title: "Changed" }));
      state.packages = change["packages"] as typeof state.packages;
      state.version += 1;
      return Promise.resolve();
    },
  );
  const uploadFhirPackage = vi.fn(() => {
    const added = { id: "example.ig", version: "1.0.0", tarballSha256: sha };
    state.uploaded = [added];
    return Promise.resolve(added);
  });
  const removeFhirPackage = vi.fn((_p: string, id: string, version: string) => {
    state.uploaded = state.uploaded.filter((u) => !(u.id === id && u.version === version));
    return Promise.resolve();
  });
  const fhirIndex = vi.fn(() =>
    options.indexFails === true
      ? Promise.reject(
          new ApiError({
            code: "fhir-packages-unavailable",
            status: 422,
            title: "The FHIR packages cannot be used",
            detail: "hl7.fhir.uv.ips#1.1.0: https://packages.fhir.org/hl7.fhir.uv.ips answered 404",
          }),
        )
      : Promise.resolve(index()),
  );
  const api = {
    settings: vi.fn(() =>
      Promise.resolve({
        version: String(state.version),
        settings: { fhirVersion: "4.0.1", packages: state.packages },
      }),
    ),
    fhirPackages: vi.fn(() => Promise.resolve(state.uploaded)),
    fhirIndex,
    updateSettings,
    uploadFhirPackage,
    removeFhirPackage,
  } as unknown as ApiClient;
  return { api, state, updateSettings, uploadFhirPackage, removeFhirPackage, fhirIndex };
}

function renderPanel(api: ApiClient, role: Role) {
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <PackagesPanel api={api} project={{ id: "prj_x", name: "MOTU", role }} />
      </MantineProvider>
    </I18nextProvider>,
  );
}

describe("PackagesPanel (A1, ADR-0030)", () => {
  it("shows a viewer the packages and the definitions, without changing them", async () => {
    const { api } = fakeApi();
    renderPanel(api, "viewer");
    const table = await screen.findByRole("table", { name: "IG packages" });
    expect(within(table).getByText("hl7.fhir.uv.ips#1.1.0")).toBeTruthy();
    expect(within(table).getByText("packages.fhir.org")).toBeTruthy();
    expect(
      await screen.findByText("FHIR definitions ready, from 2 packages (dependencies included)."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(screen.queryByLabelText(/Upload a package/)).toBeNull();
  });

  it("uploads a .tgz for an owner and adds it to the project's packages", async () => {
    const { api, state, uploadFhirPackage, updateSettings } = fakeApi();
    renderPanel(api, "owner");
    await screen.findByRole("table", { name: "IG packages" });
    const tarball = new File([new Uint8Array([31, 139, 8])], "package.tgz", {
      type: "application/gzip",
    });
    // Mantine's FileInput is a button over a hidden file input.
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    expect(input.accept).toBe(".tgz,application/gzip");
    await userEvent.upload(input, tarball);
    await userEvent.click(screen.getByRole("button", { name: "Upload" }));
    expect(
      await screen.findByText("example.ig#1.0.0 was uploaded and added to the project."),
    ).toBeTruthy();
    expect(uploadFhirPackage).toHaveBeenCalledWith("prj_x", tarball);
    expect(updateSettings).toHaveBeenCalledWith(
      "prj_x",
      {
        packages: [
          { name: "hl7.fhir.uv.ips", version: "1.1.0" },
          { name: "example.ig", version: "1.0.0" },
        ],
      },
      "1",
    );
    expect(state.packages).toHaveLength(2);
    const table = screen.getByRole("table", { name: "IG packages" });
    await waitFor(() => {
      expect(within(table).getByText("Uploaded")).toBeTruthy();
    });
  });

  it("adds a package from the registry, and refuses a malformed or repeated one", async () => {
    const { api, state } = fakeApi();
    renderPanel(api, "owner");
    await screen.findByRole("table", { name: "IG packages" });
    const input = screen.getByLabelText(/Add from packages.fhir.org/);
    await userEvent.type(input, "not a package");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(
      await screen.findByText(
        "Write the package as name#version, for example hl7.fhir.uv.ips#1.1.0.",
      ),
    ).toBeTruthy();
    await userEvent.clear(input);
    await userEvent.type(input, "hl7.fhir.uv.ips#2.0.0");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(
      await screen.findByText(
        "hl7.fhir.uv.ips is already in the project: remove it first to change its version.",
      ),
    ).toBeTruthy();
    await userEvent.clear(input);
    await userEvent.type(input, "hl7.fhir.eu.base#0.1.0");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(
      await screen.findByText("hl7.fhir.eu.base#0.1.0 was added to the project."),
    ).toBeTruthy();
    expect(state.packages.map((p) => p.name)).toEqual(["hl7.fhir.uv.ips", "hl7.fhir.eu.base"]);
  });

  it("removes a package from the project, and its upload", async () => {
    const { api, state, removeFhirPackage } = fakeApi();
    state.packages = [{ name: "example.ig", version: "1.0.0" }];
    state.uploaded = [{ id: "example.ig", version: "1.0.0", tarballSha256: "a".repeat(64) }];
    renderPanel(api, "owner");
    await userEvent.click(await screen.findByRole("button", { name: "Remove example.ig#1.0.0" }));
    expect(await screen.findByText("example.ig#1.0.0 was removed.")).toBeTruthy();
    expect(state.packages).toEqual([]);
    expect(removeFhirPackage).toHaveBeenCalledWith("prj_x", "example.ig", "1.0.0");
    expect(await screen.findByText("No IG packages: only the core package.")).toBeTruthy();
  });

  it("says why the definitions cannot be built", async () => {
    const { api } = fakeApi({ indexFails: true });
    renderPanel(api, "owner");
    expect(
      await screen.findByText(
        "The FHIR definitions cannot be built, so the FHIR checks do not run",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "hl7.fhir.uv.ips#1.1.0: https://packages.fhir.org/hl7.fhir.uv.ips answered 404",
      ),
    ).toBeTruthy();
  });
});
