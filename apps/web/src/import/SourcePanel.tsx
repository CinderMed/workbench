/**
 * The Source tab of the signed-in app (B1–B6): the project's tables, the import of a file (B1–B3),
 * and the column dictionary of each table (B4, B5). Only the signed-in app has it: the local mode opens project files only,
 * never data files (ADR-0021).
 */
import { Alert, Button, Group, Modal, Stack, Table, Text } from "@mantine/core";
import type { ProjectFile } from "@cindermed/model";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Loaded, ProjectStore } from "../storage/project-store";
import { ColumnDictionary } from "./ColumnDictionary";
import { ImportWizard } from "./ImportWizard";

export interface SourcePanelProps {
  readonly project: ProjectFile;
  readonly versions: ReadonlyMap<string, string>;
  readonly store: Pick<ProjectStore, "apply" | "newId">;
  readonly onLoaded: (loaded: Loaded) => void;
  /** Whether the caller may change the source (the edit permission). */
  readonly canEdit: boolean;
}

export function SourcePanel({ project, versions, store, onLoaded, canEdit }: SourcePanelProps) {
  const { t } = useTranslation();
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [openTable, setOpenTable] = useState<string>();
  const opened = project.sources.find((s) => s.id === openTable);
  if (opened !== undefined)
    return (
      <ColumnDictionary
        key={opened.id}
        project={project}
        source={opened}
        versions={versions}
        store={store}
        onLoaded={onLoaded}
        canEdit={canEdit}
        onBack={() => {
          setOpenTable(undefined);
        }}
      />
    );

  return (
    <Stack gap="sm">
      <Group justify="space-between">
        <Text fw={500}>{t("source.tables", { count: project.sources.length })}</Text>
        {canEdit && (
          <Button
            size="xs"
            onClick={() => {
              setNotice(undefined);
              setImporting(true);
            }}
          >
            {t("source.import")}
          </Button>
        )}
      </Group>
      {notice !== undefined && (
        <Alert
          color="green"
          withCloseButton
          onClose={() => {
            setNotice(undefined);
          }}
          title={notice}
        />
      )}
      <Table aria-label={t("source.list")}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t("source.name")}</Table.Th>
            <Table.Th>{t("source.columns")}</Table.Th>
            <Table.Th>{t("source.importedFrom")}</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {project.sources.map((s) => (
            <Table.Tr key={s.id}>
              <Table.Td>{s.name}</Table.Td>
              <Table.Td>{s.columns.length}</Table.Td>
              <Table.Td>
                {s.import?.fileName === undefined
                  ? t("source.notImported")
                  : s.import.sheet === undefined
                    ? s.import.fileName
                    : t("source.fileAndSheet", { file: s.import.fileName, sheet: s.import.sheet })}
              </Table.Td>
              <Table.Td>
                <Button
                  size="xs"
                  variant="subtle"
                  aria-label={t("source.columnsOf", { name: s.name })}
                  onClick={() => {
                    setNotice(undefined);
                    setOpenTable(s.id);
                  }}
                >
                  {t("source.openColumns")}
                </Button>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Modal
        opened={importing}
        onClose={() => {
          setImporting(false);
        }}
        title={t("import.title")}
        size="90%"
        closeOnClickOutside={false}
      >
        <ImportWizard
          project={project}
          versions={versions}
          store={store}
          onLoaded={onLoaded}
          onImported={(text) => {
            setImporting(false);
            setNotice(text);
          }}
          onCancel={() => {
            setImporting(false);
          }}
        />
      </Modal>
    </Stack>
  );
}
