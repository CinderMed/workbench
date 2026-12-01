import {
  Alert,
  AppShell,
  Avatar,
  Badge,
  Button,
  Center,
  Group,
  Loader,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type ApiClient, createApiClient } from "./api/client";
import type { AuthClient } from "./auth";
import { type ProjectSummary, ProjectScreen } from "./projects/ProjectScreen";
import { HEADER_BACKGROUND } from "./theme";
import { ProjectsPage } from "./projects/ProjectsPage";
import type { ValidationFor } from "./validation/api-validation";

type State =
  | { kind: "loading" }
  | { kind: "redirecting" }
  | { kind: "signedIn"; name: string }
  | { kind: "error"; message: string };

export interface AppProps {
  auth: AuthClient;
  location: { href: string };
  replaceUrl: (url: string) => void;
  /** The API (tests pass their own). Default: the same-origin API with the user's token. */
  api?: ApiClient;
  /** Saves a file on the user's computer. */
  download?: (name: string, text: string) => void;
  /**
   * The validation of the open project (a Web Worker in the browser, ADR-0021) and the FHIR
   * definitions for its checks and path picker, which the API serves (ADR-0030).
   */
  validation?: ValidationFor;
}

/** The project open in the grid, from the URL (`?project=<id>`), so a reload keeps it. */
function projectInUrl(href: string): string | undefined {
  return new URL(href).searchParams.get("project") ?? undefined;
}

/** A person's initials for the avatar: "Ada Mapper" → "AM". */
export function initials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w !== "");
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters
    .map((w) => Array.from(w ?? "")[0] ?? "")
    .join("")
    .toUpperCase();
}

/** "4.0.1" → "R4", "5.0.0" → "R5" (the mock-ups' FHIR badge). */
export const fhirRelease = (version: string): string =>
  version.startsWith("4.") ? "R4" : version.startsWith("5.") ? "R5" : version;

function browserDownload(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** The signed-in app: signs the user in through Keycloak, then shows their projects (A1). */
export function App({
  auth,
  location,
  replaceUrl,
  api,
  download = browserDownload,
  validation,
}: AppProps) {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [open, setOpen] = useState<string | undefined>(() => projectInUrl(location.href));
  const [summary, setSummary] = useState<ProjectSummary>();
  const back = () => {
    setOpen(undefined);
    setSummary(undefined);
    replaceUrl("/");
  };

  const start = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const url = new URL(location.href);
      if (auth.isCallback(url)) {
        const user = await auth.handleCallback();
        replaceUrl(url.pathname);
        setState({ kind: "signedIn", name: user.name });
        return;
      }
      const user = await auth.getUser();
      if (user) {
        setState({ kind: "signedIn", name: user.name });
        return;
      }
      setState({ kind: "redirecting" });
      await auth.signIn();
    } catch (error) {
      setState({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    }
  }, [auth, location, replaceUrl]);

  // Run once even under StrictMode: an OIDC callback can be exchanged only once.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start();
  }, [start]);

  const client = useMemo(
    () =>
      api ??
      createApiClient(auth.accessToken, {
        onUnauthenticated: () => {
          void auth.signIn();
        },
      }),
    [api, auth],
  );

  // One validation per open project: its definitions follow the project's FHIR packages.
  const projectValidation = useMemo(
    () => (open === undefined || validation === undefined ? undefined : validation(client, open)),
    [validation, client, open],
  );

  if (state.kind === "signedIn")
    return (
      <AppShell header={{ height: 56 }} padding={0}>
        <AppShell.Header bg={HEADER_BACKGROUND} c="white" withBorder={false}>
          <Group h="100%" px="md" justify="space-between" wrap="nowrap">
            <Group gap="lg" wrap="nowrap">
              <Group gap={6} wrap="nowrap">
                <Text fw={700} c="white">
                  {t("app.name")}
                </Text>
                <Text size="sm" c="blue.3">
                  {t("app.subtitle")}
                </Text>
              </Group>
              <Group
                gap={6}
                wrap="nowrap"
                renderRoot={(props) => <nav {...props} />}
                aria-label={t("app.breadcrumb")}
              >
                {open === undefined ? (
                  <Text c="gray.4">{t("app.projects")}</Text>
                ) : (
                  <UnstyledButton c="gray.4" onClick={back}>
                    {t("app.projects")}
                  </UnstyledButton>
                )}
                {summary !== undefined && (
                  <>
                    <Text c="gray.6">/</Text>
                    <Text fw={600} c="white" aria-current="page">
                      {summary.name}
                    </Text>
                  </>
                )}
              </Group>
              {summary !== undefined && (
                <Group gap="xs" wrap="nowrap">
                  <Badge color="indigo" variant="light">
                    {t("app.fhir", { release: fhirRelease(summary.fhirVersion) })}
                  </Badge>
                  <Badge color="gray" variant="light" c="gray.3">
                    {summary.tables > 1
                      ? t("app.sourceTables", { tables: summary.tables, columns: summary.columns })
                      : summary.file === undefined
                        ? t("app.sourceColumns", { count: summary.columns })
                        : t("app.sourceFile", { file: summary.file, count: summary.columns })}
                  </Badge>
                </Group>
              )}
            </Group>
            <Group gap="xs" wrap="nowrap">
              <Avatar color="blue" variant="filled" radius="xl" size="sm" aria-hidden>
                {initials(state.name)}
              </Avatar>
              <Text size="sm" c="gray.3">
                {t("auth.signedInAs", { name: state.name })}
              </Text>
              <Button variant="subtle" color="gray.3" size="xs" onClick={() => void auth.signOut()}>
                {t("auth.signOut")}
              </Button>
            </Group>
          </Group>
        </AppShell.Header>
        <AppShell.Main>
          {open !== undefined && projectValidation !== undefined ? (
            <ProjectScreen
              api={client}
              projectId={open}
              validator={projectValidation.validator}
              {...(projectValidation.definitions === undefined
                ? {}
                : { definitions: projectValidation.definitions })}
              onOpened={setSummary}
            />
          ) : (
            <ProjectsPage
              api={client}
              download={download}
              {...(validation === undefined
                ? {}
                : {
                    onOpen: (project: { id: string }) => {
                      setOpen(project.id);
                      replaceUrl(`/?project=${encodeURIComponent(project.id)}`);
                    },
                  })}
            />
          )}
        </AppShell.Main>
      </AppShell>
    );

  return (
    <Center h="100vh">
      <Stack align="center" gap="md">
        <Title order={1}>{t("app.name")}</Title>
        <Text c="dimmed">{t("app.subtitle")}</Text>
        {state.kind === "loading" && (
          <Group gap="xs">
            <Loader size="sm" />
            <Text>{t("auth.loading")}</Text>
          </Group>
        )}
        {state.kind === "redirecting" && <Text>{t("auth.redirecting")}</Text>}
        {state.kind === "error" && (
          <Alert color="red" title={t("auth.error", { message: state.message })}>
            <Button variant="light" color="red" onClick={() => void start()}>
              {t("auth.retry")}
            </Button>
          </Alert>
        )}
      </Stack>
    </Center>
  );
}
