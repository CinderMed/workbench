/**
 * The FHIR packages of a project (A1, ADR-0030): the IG packages it lists, from packages.fhir.org
 * or uploaded as a `.tgz` file, and whether the API could build its FHIR definitions from them.
 * Owners add and remove packages; the API enforces every rule, the panel only hides what the
 * caller's role cannot do.
 */
import {
  Alert,
  Badge,
  Button,
  FileInput,
  Group,
  Loader,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  ApiClient,
  FhirIndexInfo,
  ProjectSettings,
  Role,
  UploadedPackage,
} from "../api/client";
import { PACKAGE } from "./new-project-form";

export interface PackagesPanelProps {
  readonly api: ApiClient;
  readonly project: { readonly id: string; readonly name: string; readonly role: Role };
}

type Load =
  | { kind: "loading" }
  | { kind: "ready"; settings: ProjectSettings; uploaded: readonly UploadedPackage[] }
  | { kind: "error"; message: string };

type Definitions =
  | { kind: "building" }
  | { kind: "ready"; info: FhirIndexInfo }
  | { kind: "error"; message: string };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function PackagesPanel({ api, project }: PackagesPanelProps) {
  const { t } = useTranslation();
  const owner = project.role === "owner";
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [definitions, setDefinitions] = useState<Definitions>({ kind: "building" });
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string }>();
  const [file, setFile] = useState<File | null>(null);
  const [reference, setReference] = useState("");

  /** The settings and uploads. */
  const readPackages = useCallback(
    (): Promise<Load> =>
      Promise.all([api.settings(project.id), api.fhirPackages(project.id)]).then(
        ([settings, uploaded]): Load => ({ kind: "ready", settings, uploaded }),
        (error: unknown): Load => ({ kind: "error", message: message(error) }),
      ),
    [api, project.id],
  );
  /** The definitions, which the API builds on first use. */
  const readDefinitions = useCallback(
    (): Promise<Definitions> =>
      api.fhirIndex(project.id).then(
        (info): Definitions => ({ kind: "ready", info }),
        (error: unknown): Definitions => ({ kind: "error", message: message(error) }),
      ),
    [api, project.id],
  );
  useEffect(() => {
    let current = true;
    void readPackages().then((read) => {
      if (current) setLoad(read);
    });
    void readDefinitions().then((read) => {
      if (current) setDefinitions(read);
    });
    return () => {
      current = false;
    };
  }, [readPackages, readDefinitions]);

  const refresh = async () => {
    setDefinitions({ kind: "building" });
    setLoad(await readPackages());
    setDefinitions(await readDefinitions());
  };

  /** Runs a change, says how it went, and reads everything again. */
  const act = async (run: () => Promise<string>) => {
    try {
      setNotice({ kind: "ok", text: await run() });
    } catch (error) {
      setNotice({ kind: "error", text: message(error) });
    }
    await refresh();
  };

  if (load.kind === "loading")
    return (
      <Group gap="xs">
        <Loader size="sm" />
        <Text>{t("packages.loading")}</Text>
      </Group>
    );
  if (load.kind === "error")
    return <Alert color="red" title={t("packages.loadFailed", { message: load.message })} />;

  const { settings, uploaded } = load;
  const listed = settings.settings.packages ?? [];
  const isUploaded = (name: string, version: string) =>
    uploaded.some((u) => u.id === name && u.version === version);
  /** Sets the project's package list, at the settings version read. */
  const setPackages = (packages: readonly { name: string; version: string }[]) =>
    api.updateSettings(project.id, { packages }, settings.version);

  const upload = (tarball: File) =>
    act(async () => {
      const added = await api.uploadFhirPackage(project.id, tarball);
      setFile(null);
      if (!listed.some((p) => p.name === added.id && p.version === added.version))
        await setPackages([...listed, { name: added.id, version: added.version }]);
      return t("packages.uploaded", { name: `${added.id}#${added.version}` });
    });

  const addFromRegistry = () => {
    const match = PACKAGE.exec(reference.trim());
    if (match?.[1] === undefined || match[2] === undefined) {
      setNotice({ kind: "error", text: t("packages.referenceFormat") });
      return;
    }
    const [name, version] = [match[1], match[2]];
    void act(async () => {
      if (listed.some((p) => p.name === name))
        throw new Error(t("packages.alreadyListed", { name }));
      await setPackages([...listed, { name, version }]);
      setReference("");
      return t("packages.added", { name: `${name}#${version}` });
    });
  };

  const remove = (name: string, version: string) =>
    act(async () => {
      await setPackages(listed.filter((p) => !(p.name === name && p.version === version)));
      if (isUploaded(name, version)) await api.removeFhirPackage(project.id, name, version);
      return t("packages.removed", { name: `${name}#${version}` });
    });

  return (
    <Stack gap="sm">
      <Title order={4}>{t("packages.title", { name: project.name })}</Title>
      <Text size="sm">{t("packages.fhirVersion", { version: settings.settings.fhirVersion })}</Text>
      {notice !== undefined && (
        <Alert
          color={notice.kind === "ok" ? "green" : "red"}
          withCloseButton
          onClose={() => {
            setNotice(undefined);
          }}
          title={notice.text}
        />
      )}
      {definitions.kind === "building" && (
        <Group gap="xs">
          <Loader size="sm" />
          <Text size="sm">{t("packages.building")}</Text>
        </Group>
      )}
      {definitions.kind === "ready" && (
        <Alert
          color="green"
          title={t("packages.ready", { count: definitions.info.packages.length })}
        >
          {definitions.info.issues.length > 0 &&
            t("packages.leftOut", { count: definitions.info.issues.length })}
        </Alert>
      )}
      {definitions.kind === "error" && (
        <Alert color="red" title={t("packages.unavailable")}>
          {definitions.message}
        </Alert>
      )}

      {listed.length === 0 ? (
        <Text size="sm" c="dimmed">
          {t("packages.none")}
        </Text>
      ) : (
        <Table aria-label={t("packages.list")}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t("packages.package")}</Table.Th>
              <Table.Th>{t("packages.source")}</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {listed.map((p) => (
              <Table.Tr key={`${p.name}#${p.version}`}>
                <Table.Td>{`${p.name}#${p.version}`}</Table.Td>
                <Table.Td>
                  <Badge variant="light">
                    {isUploaded(p.name, p.version)
                      ? t("packages.fromUpload")
                      : t("packages.fromRegistry")}
                  </Badge>
                </Table.Td>
                <Table.Td>
                  {owner && (
                    <Button
                      size="xs"
                      variant="subtle"
                      color="red"
                      aria-label={t("packages.removeOne", { name: `${p.name}#${p.version}` })}
                      onClick={() => void remove(p.name, p.version)}
                    >
                      {t("packages.remove")}
                    </Button>
                  )}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}

      {owner && (
        <>
          <Group align="flex-end" gap="xs">
            <FileInput
              label={t("packages.uploadLabel")}
              description={t("packages.uploadHint")}
              accept=".tgz,application/gzip"
              value={file}
              onChange={setFile}
              style={{ flex: 1 }}
            />
            <Button disabled={file === null} onClick={() => file !== null && void upload(file)}>
              {t("packages.upload")}
            </Button>
          </Group>
          <Group align="flex-end" gap="xs">
            <TextInput
              label={t("packages.registryLabel")}
              description={t("packages.registryHint")}
              placeholder="hl7.fhir.uv.ips#1.1.0"
              value={reference}
              onChange={(e) => {
                setReference(e.currentTarget.value);
              }}
              style={{ flex: 1 }}
            />
            <Button disabled={reference.trim() === ""} onClick={addFromRegistry}>
              {t("packages.add")}
            </Button>
          </Group>
        </>
      )}
    </Stack>
  );
}
