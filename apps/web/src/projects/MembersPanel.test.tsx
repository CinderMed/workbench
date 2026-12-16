import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ApiClient, ApiError, type Members, type Role } from "../api/client";
import { createI18n } from "../i18n";
import { MembersPanel } from "./MembersPanel";

afterEach(cleanup);

/** An API holding one project's members in memory, with the API's rules for owners. */
function fakeApi(): {
  api: ApiClient;
  state: { members: Members["members"][number][]; invitations: Members["invitations"][number][] };
} {
  const state = {
    members: [
      { id: "u-ada", name: "Ada", email: "ada@example.org", role: "owner" as Role },
      { id: "u-bob", name: "Bob", email: "bob@example.org", role: "mapper" as Role },
    ],
    invitations: [{ email: "cy@example.org", role: "reviewer" as Role }],
  };
  const lastOwner = () =>
    new ApiError({
      code: "last-owner",
      status: 409,
      title: "A project keeps at least one owner",
      detail: "Make another member an owner first.",
    });
  const api: ApiClient = {
    me: vi.fn(),
    projects: vi.fn(),
    importProject: vi.fn(),
    exportProject: vi.fn(),
    members: vi.fn(() =>
      Promise.resolve({ members: [...state.members], invitations: [...state.invitations] }),
    ),
    invite: vi.fn((_p: string, email: string, role: Role) => {
      if (email === "bob@example.org")
        return Promise.reject(
          new ApiError({
            code: "already-member",
            status: 409,
            title: "Already a member",
            detail: "This person is already a member: change their role instead.",
          }),
        );
      state.invitations.push({ email, role });
      return Promise.resolve("invitation" as const);
    }),
    setRole: vi.fn((_p: string, user: string, role: Role) => {
      const owners = state.members.filter((m) => m.role === "owner");
      const member = state.members.find((m) => m.id === user);
      if (member?.role === "owner" && role !== "owner" && owners.length === 1)
        return Promise.reject(lastOwner());
      state.members = state.members.map((m) => (m.id === user ? { ...m, role } : m));
      return Promise.resolve();
    }),
    removeMember: vi.fn((_p: string, user: string) => {
      state.members = state.members.filter((m) => m.id !== user);
      return Promise.resolve();
    }),
    withdrawInvitation: vi.fn((_p: string, email: string) => {
      state.invitations = state.invitations.filter((i) => i.email !== email);
      return Promise.resolve();
    }),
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
  return { api, state };
}

function renderPanel(api: ApiClient, role: Role, me = "u-ada") {
  const onLeft = vi.fn();
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <MembersPanel
          api={api}
          project={{ id: "prj_x", name: "MOTU", role }}
          me={me}
          onLeft={onLeft}
        />
      </MantineProvider>
    </I18nextProvider>,
  );
  return { onLeft };
}

describe("the members panel (A2, #19)", () => {
  it("lets an owner invite, change roles, remove and withdraw, and shows what the API refuses", async () => {
    const { api } = fakeApi();
    renderPanel(api, "owner");
    const list = await screen.findByRole("table", { name: "Members" });
    expect(within(list).getByText("bob@example.org")).toBeTruthy();
    expect(screen.getByText("cy@example.org")).toBeTruthy();

    await userEvent.type(screen.getByLabelText(/^Invite by email/), " dee@example.org ");
    await userEvent.selectOptions(screen.getByLabelText("Your role"), "engineer");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(
      await screen.findByText(
        "dee@example.org is invited: they join when they sign in with this address.",
      ),
    ).toBeTruthy();
    expect(api.invite).toHaveBeenCalledWith("prj_x", "dee@example.org", "engineer");

    await userEvent.type(screen.getByLabelText(/^Invite by email/), "bob@example.org");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(
      await screen.findByText("This person is already a member: change their role instead."),
    ).toBeTruthy();

    await userEvent.selectOptions(screen.getByLabelText("Role of Bob"), "reviewer");
    expect(await screen.findByText("The role of Bob was changed.")).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Role of Ada"), "viewer");
    expect(await screen.findByText("Make another member an owner first.")).toBeTruthy();

    await userEvent.click(
      screen.getByRole("button", { name: "Withdraw the invitation of cy@example.org" }),
    );
    await waitFor(() => {
      expect(screen.queryByText("cy@example.org")).toBeNull();
    });
    await userEvent.click(screen.getByRole("button", { name: "Remove Bob" }));
    expect(await screen.findByText("Bob was removed.")).toBeTruthy();
    expect(within(screen.getByRole("table", { name: "Members" })).queryByText("Bob")).toBeNull();
  });

  it("shows other roles the members only, and lets anyone leave", async () => {
    const { api } = fakeApi();
    const { onLeft } = renderPanel(api, "mapper", "u-bob");
    await screen.findByRole("table", { name: "Members" });
    expect(screen.queryByLabelText(/^Invite by email/)).toBeNull();
    expect(screen.queryByLabelText("Role of Ada")).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove Ada" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Withdraw/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Leave" }));
    await waitFor(() => {
      expect(onLeft).toHaveBeenCalledOnce();
    });
    expect(api.removeMember).toHaveBeenCalledWith("prj_x", "u-bob");
  });
});
