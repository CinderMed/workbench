/**
 * A project opened in the signed-in app (#221): the same grid and roles as the local mode
 * (`ProjectView`, ADR-0021), on the API store. A conflict opens the comparison (A3), and the
 * user chooses which version to keep.
 */
import { Alert, Button, Group, Loader, Stack, Text, Title } from "@mantine/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient, Role } from "../api/client";
import { SourcePanel } from "../import/SourcePanel";
import { ProjectView } from "../local/LocalApp";
import { CommentsPanel } from "./CommentsPanel";
import { ApiStore } from "../storage/api-store";
import { ConflictDialog } from "../storage/ConflictDialog";
import type { Loaded } from "../storage/project-store";
import { type Choice, type Conflict, resolvingStore } from "../storage/resolving-store";
import type { BrowserDefinitions } from "../validation/index-fetch";
import type { Validator } from "../validation/use-validation";

export interface ProjectScreenProps {
  readonly api: ApiClient;
  readonly projectId: string;
  readonly validator: Validator;
  readonly definitions?: () => Promise<BrowserDefinitions>;
  readonly onBack: () => void;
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
  onBack,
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

  return (
    <Stack gap="md" p="md">
      <Group justify="space-between">
        <Group gap="xs">
          <Button variant="subtle" onClick={onBack}>
            {t("project.back")}
          </Button>
          {state.kind === "open" && <Title order={2}>{state.loaded.project.project.name}</Title>}
        </Group>
      </Group>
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
          source={
            <SourcePanel
              project={state.loaded.project}
              versions={state.loaded.versions}
              store={store.resolving}
              onLoaded={onLoaded}
              canEdit={role !== undefined && EDITORS.includes(role)}
            />
          }
          comments={
            <CommentsPanel
              api={api}
              projectId={projectId}
              project={state.loaded.project}
              onChanged={() => {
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
