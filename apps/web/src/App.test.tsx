import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { type ApiClient, createApiClient } from "./api/client";
import type { AuthClient, SignedInUser } from "./auth";
import { createI18n } from "./i18n";
import metastraProject from "../../../fixtures/fml-examples/metastra/project.json";
import { type ProjectFile } from "@cindermed/model";
import { mockLayout } from "./test-layout";
import { fakeServer } from "./test-support/fake-server";
import { validateAll } from "./validation/validate";

afterEach(cleanup);

function fakeAuth(overrides: Partial<AuthClient> = {}): AuthClient {
  return {
    isCallback: (url) => url.searchParams.has("code"),
    handleCallback: vi.fn<() => Promise<SignedInUser>>().mockResolvedValue({ name: "Ada Mapper" }),
    getUser: vi.fn<() => Promise<SignedInUser | null>>().mockResolvedValue(null),
    signIn: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    signOut: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    accessToken: vi.fn<() => Promise<string | null>>().mockResolvedValue("token"),
    ...overrides,
  };
}

const noProjects: ApiClient = {
  me: () =>
    Promise.resolve({ user: { id: "u-ada", name: "Ada", email: "ada@example.org" }, projects: [] }),
  projects: () => Promise.resolve([]),
  importProject: vi.fn(),
  exportProject: vi.fn(),
  members: vi.fn(),
  invite: vi.fn(),
  setRole: vi.fn(),
  removeMember: vi.fn(),
  withdrawInvitation: vi.fn(),
  loadProject: vi.fn(),
  batch: vi.fn(),
  comments: vi.fn(),
  addComment: vi.fn(),
  resolveComment: vi.fn(),
  deleteComment: vi.fn(),
  settings: vi.fn(),
  updateSettings: vi.fn(),
  fhirIndex: vi.fn(),
  fhirIndexFile: vi.fn(),
  fhirPackages: vi.fn(),
  uploadFhirPackage: vi.fn(),
  removeFhirPackage: vi.fn(),
  terminology: vi.fn(() => Promise.resolve({ search: false, systems: [] })),
  searchCodes: vi.fn(),
  issues: vi.fn(),
  verify: vi.fn(),
  exportFile: vi.fn(),
};

function renderApp(auth: AuthClient, href = "http://localhost:8080/", api: ApiClient = noProjects) {
  const replaceUrl = vi.fn<(url: string) => void>();
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <App auth={auth} location={{ href }} replaceUrl={replaceUrl} api={api} />
      </MantineProvider>
    </I18nextProvider>,
  );
  return { replaceUrl };
}

describe("App", () => {
  it("redirects to the Keycloak login when nobody is signed in", async () => {
    const auth = fakeAuth();
    renderApp(auth);
    expect(await screen.findByText("Redirecting to sign in…")).toBeTruthy();
    expect(auth.signIn).toHaveBeenCalledOnce();
  });

  it("shows the signed-in user and signs out", async () => {
    const auth = fakeAuth({ getUser: vi.fn().mockResolvedValue({ name: "Ada Mapper" }) });
    renderApp(auth);
    expect(await screen.findByText("Signed in as Ada Mapper")).toBeTruthy();
    expect(auth.signIn).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(auth.signOut).toHaveBeenCalledOnce();
  });

  it("completes the login callback and removes code and state from the URL", async () => {
    const auth = fakeAuth();
    const { replaceUrl } = renderApp(auth, "http://localhost:8080/?code=abc&state=xyz");
    expect(await screen.findByText("Signed in as Ada Mapper")).toBeTruthy();
    expect(auth.handleCallback).toHaveBeenCalledOnce();
    expect(replaceUrl).toHaveBeenCalledWith("/");
  });

  it("shows the error and retries", async () => {
    const getUser = vi
      .fn<() => Promise<SignedInUser | null>>()
      .mockRejectedValueOnce(new Error("Keycloak unreachable"))
      .mockResolvedValueOnce({ name: "Ada Mapper" });
    renderApp(fakeAuth({ getUser }));
    expect(await screen.findByText("Sign-in failed: Keycloak unreachable")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Signed in as Ada Mapper")).toBeTruthy();
  });

  it("shows the signed-in user's projects", async () => {
    const auth = fakeAuth({ getUser: vi.fn().mockResolvedValue({ name: "Ada Mapper" }) });
    renderApp(auth);
    expect(
      await screen.findByText("You have no projects yet: create one, or import a project file."),
    ).toBeTruthy();
  });

  it("sends the token to the API, and signs in again when the API answers 401", async () => {
    const auth = fakeAuth({ getUser: vi.fn().mockResolvedValue({ name: "Ada Mapper" }) });
    // A fresh response for each call: a body can be read once.
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            code: "unauthenticated",
            status: 401,
            title: "Authentication required",
          }),
          { status: 401, headers: { "content-type": "application/problem+json" } },
        ),
      ),
    );
    const api = createApiClient(auth.accessToken, {
      fetch,
      onUnauthenticated: () => void auth.signIn(),
    });
    renderApp(auth, "http://localhost:8080/", api);
    expect(await screen.findByText(/The projects could not be loaded/)).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith("/api/projects", expect.objectContaining({ method: "GET" }));
    for (const [, init] of fetch.mock.calls)
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer token");
    expect(auth.signIn).toHaveBeenCalled();
  });

  it("opens a project from the list in the grid, keeps it in the URL, and goes back", async () => {
    const restore = mockLayout(1600);
    const server = fakeServer(JSON.parse(JSON.stringify(metastraProject)) as ProjectFile);
    const api = {
      ...server.api,
      me: () =>
        Promise.resolve({
          user: { id: "u-ada", name: "Ada", email: "ada@example.org" },
          projects: [],
        }),
      projects: () =>
        Promise.resolve([
          { id: "prj_metastra", name: "Metastra", fhirVersion: "4.0.1", role: "owner" as const },
        ]),
    };
    const replaceUrl = vi.fn<(url: string) => void>();
    render(
      <I18nextProvider i18n={createI18n()}>
        <MantineProvider>
          <App
            auth={fakeAuth({ getUser: vi.fn().mockResolvedValue({ name: "Ada Mapper" }) })}
            location={{ href: "http://localhost:8080/" }}
            replaceUrl={replaceUrl}
            api={api}
            validation={() => ({
              validator: (p) => validateAll(p, { message: "no definitions in this test" }),
            })}
          />
        </MantineProvider>
      </I18nextProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Open Metastra" }));
    expect(await screen.findByRole("grid")).toBeTruthy();
    expect(replaceUrl).toHaveBeenLastCalledWith("/?project=prj_metastra");
    const breadcrumb = screen.getByRole("navigation", { name: "Where you are" });
    expect(await within(breadcrumb).findByText("Metastra")).toBeTruthy();
    expect(screen.getByText("FHIR R4")).toBeTruthy();
    await userEvent.click(within(breadcrumb).getByRole("button", { name: "Projects" }));
    expect(await screen.findByRole("table", { name: "Projects" })).toBeTruthy();
    expect(replaceUrl).toHaveBeenLastCalledWith("/");
    restore();
  });
});
