/**
 * The Export page of the signed-in app (#277; specification, "Frontend": validation results, FML
 * verification, downloads; G7, G10, H1, H3). Everything here runs on the server (ADR-0012): the
 * full validation, the grammar check and the files. The FML package is blocked while the project
 * has errors; the mapping table and the project file are always available, the mapping table with
 * the findings in its Issues column.
 */
import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import type { ProjectFile, ValidationResult } from "@cindermed/model";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type ApiClient,
  ApiError,
  type ExportRequest,
  type Role,
  type ServerIssues,
  type Verification,
} from "../api/client";
import { FmlView } from "../fml/FmlView";
import { type CellAddress, locateFinding } from "../grid/findings";
import { FindingsList } from "../validation/FindingsList";

/** The roles that may verify and export (specification, "Permissions"). */
export const EXPORTERS: readonly Role[] = ["owner", "mapper", "reviewer", "engineer"];

/** A package version as the API takes it (semantic versioning). */
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;

type Delimiter = "," | ";" | "\t";

export interface ExportPanelProps {
  readonly api: ApiClient;
  readonly projectId: string;
  readonly project: ProjectFile;
  /** The caller's role; undefined while it is read. */
  readonly role: Role | undefined;
  /** Shows the cell of a finding in the grid. */
  readonly onGoTo: (address: CellAddress) => void;
  /** Saves a downloaded file on the user's computer. */
  readonly save: (name: string, data: Blob) => void;
  /** A row to show in the FML view, from the grid's "Show its FML" (G6). */
  readonly focus?: { readonly mappingId: string; readonly nonce: number } | undefined;
}

/** The roles of the FML view (specification, "Permissions"). */
export const FML_VIEWERS: readonly Role[] = ["owner", "engineer"];

type IssuesState =
  | { kind: "loading" }
  | { kind: "done"; issues: ServerIssues }
  | { kind: "failed"; message: string };

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export function ExportPanel({
  api,
  projectId,
  project,
  role,
  onGoTo,
  save,
  focus,
}: ExportPanelProps) {
  const { t } = useTranslation();
  const mayExport = role !== undefined && EXPORTERS.includes(role);
  const mayViewFml = role !== undefined && FML_VIEWERS.includes(role);
  const [issues, setIssues] = useState<IssuesState>({ kind: "loading" });
  const [version, setVersion] = useState("");
  const [delimiter, setDelimiter] = useState<Delimiter>(",");
  // A verification holds for the project it was made on: a change hides it.
  const [verified, setVerified] = useState<{ project: ProjectFile; result: Verification }>();
  const verification = verified?.project === project ? verified.result : undefined;
  const [busy, setBusy] = useState<string>();
  const [failure, setFailure] = useState<{ text: string; results?: readonly ValidationResult[] }>();

  // Bumped by "Check again"; the project changing checks again too.
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    Promise.resolve()
      .then(() => api.issues(projectId))
      .then(
        (found) => {
          if (!current) return;
          setIssues({ kind: "done", issues: found });
        },
        (error: unknown) => {
          if (current) setIssues({ kind: "failed", message: messageOf(error) });
        },
      );
    return () => {
      current = false;
    };
  }, [api, projectId, project, round]);
  const check = () => {
    setIssues({ kind: "loading" });
    setRound((n) => n + 1);
  };

  const versionError =
    version.trim() !== "" && !SEMVER.test(version.trim()) ? t("export.versionInvalid") : undefined;
  const packageVersion = version.trim() === "" ? undefined : version.trim();
  const errors = issues.kind === "done" ? issues.issues.errors : undefined;

  const run = async (name: string, action: () => Promise<void>) => {
    setBusy(name);
    setFailure(undefined);
    try {
      await action();
    } catch (error) {
      setFailure({
        text: t("export.failed", { message: messageOf(error) }),
        ...(error instanceof ApiError && error.problem.results !== undefined
          ? { results: error.problem.results }
          : {}),
      });
    } finally {
      setBusy(undefined);
    }
  };

  const verify = () =>
    run("verify", async () => {
      setVerified({ project, result: await api.verify(projectId, packageVersion) });
    });

  // A row shown from the grid: verify (again) to show its FML.
  const focusNonce = focus?.nonce;
  useEffect(() => {
    if (focusNonce === undefined || !mayViewFml) return;
    void Promise.resolve().then(verify);
    // Only when asked from the grid, not on every edit of the version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNonce, mayViewFml]);

  const goToRow = (mappingId: string) => {
    const address = locateFinding(project, {
      severity: "warning",
      code: "FML_VIEW",
      objectKind: "mapping",
      id: mappingId,
      message: "",
    });
    if (address !== undefined) onGoTo(address);
  };
  const fmlTables =
    verification?.ok === true
      ? verification.tables.flatMap((table) =>
          table.fml === undefined || table.rules === undefined
            ? []
            : [{ source: table.source, fml: table.fml, rules: table.rules }],
        )
      : [];

  const download = (name: string, request: ExportRequest) =>
    run(name, async () => {
      const file = await api.exportFile(projectId, request);
      save(file.name, file.data);
    });

  return (
    <Stack gap="lg" maw={1100}>
      <Stack gap="xs">
        <Group justify="space-between">
          <Title order={3}>{t("export.validationTitle")}</Title>
          <Button size="xs" variant="light" onClick={check} loading={issues.kind === "loading"}>
            {t("export.checkAgain")}
          </Button>
        </Group>
        {issues.kind === "loading" && (
          <Group gap="xs">
            <Loader size="xs" />
            <Text size="sm">{t("export.checking")}</Text>
          </Group>
        )}
        {issues.kind === "failed" && (
          <Alert color="red">{t("export.checkFailed", { message: issues.message })}</Alert>
        )}
        {issues.kind === "done" && (
          <>
            <Group gap="xs" data-testid="export-summary">
              <Badge color={issues.issues.errors > 0 ? "red" : "green"} variant="light">
                {t("validation.errors", { count: issues.issues.errors })}
              </Badge>
              <Badge color={issues.issues.warnings > 0 ? "yellow" : "gray"} variant="light">
                {t("validation.warnings", { count: issues.issues.warnings })}
              </Badge>
              <Text size="sm" c="dimmed">
                {issues.issues.fhir.kind === "checked"
                  ? t("validation.fhirChecked", { version: issues.issues.fhir.fhirVersion })
                  : issues.issues.fhir.kind === "unavailable"
                    ? t("export.fhirUnavailable", { message: issues.issues.fhir.message })
                    : t("validation.fhirNotRun")}
              </Text>
            </Group>
            <FindingsList project={project} results={issues.issues.results} onChoose={onGoTo} />
          </>
        )}
      </Stack>

      {role !== undefined && !mayExport && (
        <Alert color="gray">{t("export.notAllowed", { role: t(`projects.roles.${role}`) })}</Alert>
      )}

      {mayExport && (
        <>
          <Stack gap="xs">
            <Title order={3}>{t("export.verifyTitle")}</Title>
            <Text size="sm" c="dimmed">
              {t("export.verifyHint")}
            </Text>
            <Group align="flex-end">
              <TextInput
                label={t("export.version")}
                description={t("export.versionHint")}
                placeholder="1.0.0"
                value={version}
                onChange={(event) => {
                  setVersion(event.currentTarget.value);
                }}
                error={versionError}
                w={260}
              />
              <Button
                onClick={() => void verify()}
                loading={busy === "verify"}
                disabled={versionError !== undefined || busy !== undefined}
              >
                {t("export.verify")}
              </Button>
            </Group>
            {verification?.ok === true && (
              <Alert
                color="green"
                title={t("export.verified", { version: verification.package.version })}
              >
                <Table aria-label={t("export.tablesTitle")} withRowBorders={false}>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>{t("export.table")}</Table.Th>
                      <Table.Th>{t("export.creates")}</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {verification.tables.map((table) => (
                      <Table.Tr key={table.source}>
                        <Table.Td>{table.source}</Table.Td>
                        <Table.Td>{table.creates.join(", ")}</Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Alert>
            )}
            {verification?.ok === false && (
              <Alert
                color="red"
                title={t("export.blocked", {
                  count: verification.results.filter((r) => r.severity === "error").length,
                })}
              >
                <FindingsList project={project} results={verification.results} onChoose={onGoTo} />
              </Alert>
            )}
          </Stack>

          {mayViewFml && (
            <Stack gap="xs">
              <Title order={3}>{t("fml.title")}</Title>
              {fmlTables.length === 0 ? (
                <Text size="sm" c="dimmed">
                  {t("fml.verifyFirst")}
                </Text>
              ) : (
                <FmlView project={project} tables={fmlTables} focus={focus} onGoToRow={goToRow} />
              )}
            </Stack>
          )}

          <Stack gap="xs">
            <Title order={3}>{t("export.downloadTitle")}</Title>
            <Group align="center">
              <Button
                onClick={() =>
                  void download("fml", {
                    format: "fml",
                    ...(packageVersion === undefined ? {} : { packageVersion }),
                  })
                }
                loading={busy === "fml"}
                disabled={
                  errors === undefined ||
                  errors > 0 ||
                  versionError !== undefined ||
                  busy !== undefined
                }
              >
                {t("export.fml")}
              </Button>
              <Text size="sm" c="dimmed">
                {errors !== undefined && errors > 0
                  ? t("export.fmlBlocked", { count: errors })
                  : t("export.fmlHint")}
              </Text>
            </Group>
            <Group align="center">
              <Button
                variant="light"
                onClick={() => void download("csv", { format: "csv", delimiter })}
                loading={busy === "csv"}
                disabled={busy !== undefined}
              >
                {t("export.csv")}
              </Button>
              <SegmentedControl
                aria-label={t("export.delimiter")}
                size="xs"
                value={delimiter}
                onChange={(value) => {
                  setDelimiter(value);
                }}
                data={[
                  { value: ",", label: t("export.comma") },
                  { value: ";", label: t("export.semicolon") },
                  { value: "\t", label: t("export.tabDelimiter") },
                ]}
              />
              <Button
                variant="light"
                onClick={() => void download("xlsx", { format: "xlsx" })}
                loading={busy === "xlsx"}
                disabled={busy !== undefined}
              >
                {t("export.xlsx")}
              </Button>
              <Button
                variant="light"
                onClick={() => void download("json", { format: "json" })}
                loading={busy === "json"}
                disabled={busy !== undefined}
              >
                {t("export.json")}
              </Button>
            </Group>
            <Text size="sm" c="dimmed">
              {t("export.tableHint")}
            </Text>
          </Stack>
        </>
      )}

      {failure !== undefined && (
        <Alert color="red" title={failure.text}>
          {failure.results !== undefined && (
            <FindingsList project={project} results={failure.results} onChoose={onGoTo} />
          )}
        </Alert>
      )}
    </Stack>
  );
}
