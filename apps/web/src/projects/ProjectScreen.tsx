/**
 * A project opened in the signed-in app (#221): the same grid and roles as the local mode
 * (`ProjectView`, ADR-0021), on the API store. A conflict opens the comparison (A3), and the
 * user chooses which version to keep.
 */
import { Alert, Group, Loader, Stack, Text } from "@mantine/core";
import type { ProjectFile } from "@cindermed/model";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient, ApiComment, Role } from "../api/client";
import { SourcePanel } from "../import/SourcePanel";
import { ProjectView } from "../local/LocalApp";
import type { CodeSearch } from "../valuemaps/CodeSearchPanel";
import { CommentsPanel } from "./CommentsPanel";
import { ExportPanel, FML_VIEWERS } from "./ExportPanel";
import { RowComments } from "./RowComments";
import { ApiStore } from "../storage/api-store";
import { ConflictDialog } from "../storage/ConflictDialog";
import type { Loaded } from "../storage/project-store";
import { type Choice, type Conflict, resolvingStore } from "../storage/resolving-store";
import type { BrowserDefinitions } from "../validation/index-fetch";
import type { Validator } from "../validation/use-validation";

/** What the header shows of the open project: name, FHIR version and its source (#239). */
export interface ProjectSummary {
  readonly name: string;
  readonly fhirVersion: string;
  readonly tables: number;
  readonly columns: number;
  /** The file the only table was imported from, if any. */
  readonly file?: string;
}

export function projectSummary(project: ProjectFile): ProjectSummary {
  const [only, ...others] = project.sources;
  const file = others.length === 0 ? only.import?.fileName : undefined;
  return {
    name: project.project.name,
    fhirVersion: project.project.fhirVersion,
    tables: project.sources.length,
    columns: project.sources.reduce((n, s) => n + s.columns.length, 0),
    ...(file === undefined ? {} : { file }),
  };
}

export interface ProjectScreenProps {
  readonly api: ApiClient;
  readonly projectId: string;
  readonly validator: Validator;
  readonly definitions?: () => Promise<BrowserDefinitions>;
  /** The project as loaded and after each change, for the header (name, FHIR, source). */
  readonly onOpened?: (summary: ProjectSummary) => void;
  /** Saves a downloaded file on the user's computer (the Export page). */
  readonly save?: (name: string, data: Blob) => void;
}

/** Saves a file through a temporary link. */
export function browserSave(name: string, data: Blob): void {
  const url = URL.createObjectURL(data);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** The roles that may edit the source (specification, "Permissions"). */
const EDITORS: readonly Role[] = ["owner", "mapper", "engineer"];

type State =
  { kind: "loading" } | { kind: "open"; loaded: Loaded } | { kind: "error"; message: string };

export function ProjectScreen({
  api,
  projectId,
  validator,
  definitions,
  onOpened,
  save = browserSave,
}: ProjectScreenProps) {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ kind: "loading" });
  // The conflict shown, with the function that answers the store's question.
  const [pending, setPending] = useState<{
    conflict: Conflict;
    answer: (choice: Choice) => void;
  }>();

  const store = useMemo(() => {
    const base = new ApiStore(api, projectId);
    return {
      base,
      resolving: resolvingStore(
        base,
        (found) =>
          new Promise<Choice>((resolve) => {
            setPending({ conflict: found, answer: resolve });
          }),
      ),
    };
  }, [api, projectId]);

  // The caller's role in the project, to offer only what it may do (the API checks it anyway).
  const [role, setRole] = useState<Role>();
  useEffect(() => {
    let current = true;
    Promise.resolve()
      .then(() => api.me())
      .then((me) => me.projects.find((p) => p.id === projectId)?.role)
      .then(
        (found) => {
          if (current) setRole(found);
        },
        () => undefined,
      );
    return () => {
      current = false;
    };
  }, [api, projectId]);

  useEffect(() => {
    let current = true;
    store.base.load().then(
      (loaded) => {
        if (current) setState({ kind: "open", loaded });
      },
      (error: unknown) => {
        if (current)
          setState({
            kind: "error",
            message: error instanceof Error ? error.message : String(error),
          });
      },
    );
    return () => {
      current = false;
    };
  }, [store]);

  const onLoaded = useCallback((loaded: Loaded) => {
    setState({ kind: "open", loaded });
  }, []);

  // Every comment, for the rows' counts and detail panels; read again after a change.
  const [comments, setComments] = useState<readonly ApiComment[]>([]);
  const loadComments = useCallback(
    () =>
      Promise.resolve()
        .then(() => api.comments(projectId))
        .then(setComments, () => undefined),
    [api, projectId],
  );
  useEffect(() => {
    void loadComments();
  }, [loadComments]);
  const commentCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of comments)
      if (c.target.kind === "mapping") counts.set(c.target.id, (counts.get(c.target.id) ?? 0) + 1);
    return counts;
  }, [comments]);

  /** The code search of the value maps (E2), when the server has a terminology service. */
  const [codeSearch, setCodeSearch] = useState<CodeSearch>();
  useEffect(() => {
    let current = true;
    api.terminology().then(
      (status) => {
        if (current && status.search && status.systems.length > 0)
          setCodeSearch({
            systems: status.systems,
            search: (text, system) => api.searchCodes(text, system),
          });
      },
      // Without the service the editor simply has no search: codes are typed by hand.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [api]);

  const opened = state.kind === "open" ? state.loaded.project : undefined;
  const summaryKey = opened === undefined ? "" : JSON.stringify(projectSummary(opened));
  useEffect(() => {
    if (summaryKey !== "") onOpened?.(JSON.parse(summaryKey) as ProjectSummary);
  }, [summaryKey, onOpened]);

  return (
    <Stack gap="md" p="md">
      {state.kind === "loading" && (
        <Group gap="xs">
          <Loader size="sm" />
          <Text>{t("project.loading")}</Text>
        </Group>
      )}
      {state.kind === "error" && (
        <Alert color="red" title={t("project.loadFailed", { message: state.message })} />
      )}
      {state.kind === "open" && (
        <ProjectView
          project={state.loaded.project}
          versions={state.loaded.versions}
          store={store.resolving}
          onLoaded={onLoaded}
          validator={validator}
          {...(definitions === undefined ? {} : { definitions })}
          commentCounts={commentCounts}
          codeSearch={codeSearch}
          rowComments={(mappingId) => (
            <RowComments
              mappingId={mappingId}
              comments={comments}
              onAdd={async (comment) => {
                await api.addComment(projectId, comment);
                await loadComments();
                // A comment may give the row a review: read the project again.
                await store.base.load().then(onLoaded, () => undefined);
              }}
            />
          )}
          source={
            <SourcePanel
              project={state.loaded.project}
              versions={state.loaded.versions}
              store={store.resolving}
              onLoaded={onLoaded}
              canEdit={role !== undefined && EDITORS.includes(role)}
            />
          }
          fmlView={role !== undefined && FML_VIEWERS.includes(role)}
          exportPanel={({ goTo, fmlFocus }) => (
            <ExportPanel
              api={api}
              projectId={projectId}
              project={state.loaded.project}
              role={role}
              onGoTo={goTo}
              save={save}
              focus={fmlFocus}
            />
          )}
          comments={
            <CommentsPanel
              api={api}
              projectId={projectId}
              project={state.loaded.project}
              onChanged={() => {
                void loadComments();
                void store.base.load().then(onLoaded, () => undefined);
              }}
            />
          }
        />
      )}
      <ConflictDialog
        conflict={pending?.conflict}
        onChoose={(choice) => {
          pending?.answer(choice);
          setPending(undefined);
        }}
      />
    </Stack>
  );
}
