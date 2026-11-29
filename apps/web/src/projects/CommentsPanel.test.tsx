import { MantineProvider } from "@mantine/core";
import { type ProjectFile, isProjectFile } from "@cindermed/model";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import metastraProject from "../../../../fixtures/fml-examples/metastra/project.json";
import { type ApiClient, type ApiComment, ApiError, type NewComment } from "../api/client";
import { createI18n } from "../i18n";
import { fakeServer } from "../test-support/fake-server";
import { CommentsPanel } from "./CommentsPanel";

afterEach(cleanup);

const must = <T,>(value: T | undefined): T => {
  if (value === undefined) throw new Error("not found");
  return value;
};

const project = (): ProjectFile => {
  const copy = JSON.parse(JSON.stringify(metastraProject)) as unknown;
  if (!isProjectFile(copy)) throw new Error("not a project");
  return copy;
};

/** The comment routes in memory, with the API's threading and filters (ADR-0029). */
function withComments(me = "Bob") {
  const server = fakeServer(project());
  let comments: ApiComment[] = [];
  let n = 0;
  const comments_ = vi.fn((_p: string, filter?: "unresolved" | "mentions") =>
    Promise.resolve(
      comments.filter((c) =>
        filter === "unresolved"
          ? c.resolved !== true
          : filter === "mentions"
            ? c.text.toLowerCase().includes(`@${me.toLowerCase()}`)
            : true,
      ),
    ),
  );
  const addComment = vi.fn((_p: string, c: NewComment) => {
    if (c.text.includes("forbidden"))
      return Promise.reject(
        new ApiError({
          code: "forbidden",
          status: 403,
          title: "Not allowed",
          detail: "The viewer role cannot comment in this project.",
        }),
      );
    n += 1;
    const answered = comments.find((x) => x.id === c.replyTo);
    const created: ApiComment = {
      id: `cmt_${String(n).padStart(6, "0")}`,
      target: c.target,
      version: "1",
      author: me,
      createdAt: "2026-11-29T10:00:00Z",
      text: c.text.trim(),
      ...(c.replyTo === undefined ? {} : { replyTo: answered?.replyTo ?? c.replyTo }),
      ...(c.on === undefined ? {} : { on: c.on }),
    };
    comments = [...comments, created];
    return Promise.resolve(created);
  });
  const resolveComment = vi.fn((_p: string, c: ApiComment, resolved: boolean) => {
    comments = comments.map((x) =>
      x.id === c.id ? { ...x, resolved, version: String(Number(x.version) + 1) } : x,
    );
    return Promise.resolve();
  });
  const deleteComment = vi.fn((_p: string, c: ApiComment) => {
    comments = comments.filter((x) => x.id !== c.id && x.replyTo !== c.id);
    return Promise.resolve();
  });
  const api: ApiClient = {
    ...server.api,
    comments: comments_,
    addComment,
    resolveComment,
    deleteComment,
  };
  return { ...server, api };
}

function renderPanel(server: ReturnType<typeof withComments>) {
  const onChanged = vi.fn();
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <CommentsPanel
          api={server.api}
          projectId="prj_metastra"
          project={server.project()}
          onChanged={onChanged}
        />
      </MantineProvider>
    </I18nextProvider>,
  );
  return { onChanged };
}

describe("the comments panel (A6, #43)", () => {
  it("comments on a row's cell, threads a reply, resolves and deletes", async () => {
    const server = withComments();
    const { onChanged } = renderPanel(server);
    expect(await screen.findByText("No comments here.")).toBeTruthy();
    const row = server.project().mappings[0];
    if (row === undefined) throw new Error("fixture changed");

    await userEvent.selectOptions(screen.getByLabelText("About"), `mapping/${row.id}`);
    await userEvent.selectOptions(screen.getByLabelText("Cell"), "field:path");
    await userEvent.type(
      screen.getByRole("textbox", { name: "Comment" }),
      "Should this be valueQuantity? @Ada",
    );
    await userEvent.click(screen.getByRole("button", { name: "Add comment" }));
    expect(await screen.findByText("Should this be valueQuantity? @Ada")).toBeTruthy();
    expect(screen.getByText(`On ${row.code} · cell Element`)).toBeTruthy();
    expect(server.api.addComment).toHaveBeenLastCalledWith("prj_metastra", {
      target: { kind: "mapping", id: row.id },
      text: "Should this be valueQuantity? @Ada",
      on: { field: "path" },
    });
    expect(onChanged).toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    expect(screen.getByText("Replying to Bob")).toBeTruthy();
    await userEvent.type(screen.getByRole("textbox", { name: "Comment" }), "Yes");
    await userEvent.click(must(screen.getAllByRole("button", { name: "Reply" }).at(-1)));
    expect(await screen.findByText("Yes")).toBeTruthy();
    expect(vi.mocked(server.api.addComment).mock.calls.at(-1)?.[1]).toMatchObject({
      replyTo: "cmt_000001",
    });

    await userEvent.click(screen.getByRole("button", { name: "Resolve" }));
    expect(await screen.findByText("Resolved")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Reopen" }));
    await waitFor(() => {
      expect(screen.queryByText("Resolved")).toBeNull();
    });

    await userEvent.click(
      must(screen.getAllByRole("button", { name: "Delete the comment by Bob" })[0]),
    );
    expect(await screen.findByText("No comments here.")).toBeTruthy();
  });

  it("comments on a value-map entry, filters, and shows a refusal with its reason", async () => {
    const server = withComments();
    renderPanel(server);
    await screen.findByText("No comments here.");
    const map = server.project().valueMaps[0];
    const entry = map?.entries[0];
    if (map === undefined || entry === undefined) throw new Error("fixture changed");
    await userEvent.selectOptions(screen.getByLabelText("About"), `valueMap/${map.id}`);
    await userEvent.selectOptions(screen.getByLabelText("Entry"), `entry:${entry.sourceValue}`);
    await userEvent.type(screen.getByRole("textbox", { name: "Comment" }), "A question for @Bob");
    await userEvent.click(screen.getByRole("button", { name: "Add comment" }));
    expect(await screen.findByText(`On ${map.name} · entry ${entry.sourceValue}`)).toBeTruthy();

    await userEvent.type(screen.getByRole("textbox", { name: "Comment" }), "Nobody mentioned");
    await userEvent.click(screen.getByRole("button", { name: "Add comment" }));
    await screen.findByText("Nobody mentioned");
    await userEvent.click(screen.getByText("Mentioning me"));
    await waitFor(() => {
      expect(screen.queryByText("Nobody mentioned")).toBeNull();
    });
    expect(screen.getByText("A question for @Bob")).toBeTruthy();
    expect(server.api.comments).toHaveBeenLastCalledWith("prj_metastra", "mentions");

    await userEvent.type(screen.getByRole("textbox", { name: "Comment" }), "forbidden");
    await userEvent.click(screen.getByRole("button", { name: "Add comment" }));
    expect(await screen.findByText("The viewer role cannot comment in this project.")).toBeTruthy();
  });
});
