/**
 * The Source tab of the signed-in app (B1–B6, B11): the project's tables with their description
 * and row key, the import of a file as a new table (B1–B3), each table's properties and deletion,
 * the column dictionary of each table (B4–B6) and, under the tables, the relations between them
 * (B11). Only the signed-in app has it: the local mode opens project files only, never data files
 * (ADR-0021).
 */
import { ActionIcon, Alert, Button, Group, Menu, Modal, Stack, Table, Text } from "@mantine/core";
import type { ProjectFile } from "@cindermed/model";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Loaded, ProjectStore, StoreChange, StoreResult } from "../storage/project-store";
import { ColumnDictionary } from "./ColumnDictionary";
import { ImportWizard } from "./ImportWizard";
import { type RelationAction, RelationDialog } from "./RelationDialog";
import { relationText, relationUses } from "./relation-edit";
import { type TableAction, TableForm } from "./TableForm";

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
  const [notice, setNotice] = useState<{ ok: boolean; text: string }>();
  const [openTable, setOpenTable] = useState<string>();
  const [action, setAction] = useState<TableAction>();
  const [relationAction, setRelationAction] = useState<RelationAction>();
  const [busy, setBusy] = useState(false);

  /** Saves a table action's changes and closes its dialog when they are saved. */
  const save = async (changes: StoreChange[], done: string) => {
    setBusy(true);
    let result: StoreResult;
    try {
      result = await store.apply(changes);
    } catch (error) {
      setBusy(false);
      setNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
      return;
    }
    setBusy(false);
    if (result.ok) {
      onLoaded(result);
      setAction(undefined);
      setRelationAction(undefined);
      setNotice({ ok: true, text: done });
      return;
    }
    if (result.reason === "conflict") onLoaded(result.current);
    setAction(undefined);
    setRelationAction(undefined);
    setNotice({
      ok: false,
      text:
        result.reason === "invalid"
          ? result.results.map((r) => r.message).join("; ")
          : result.reason === "conflict"
            ? t("grid.conflict")
            : t("grid.notSaved", { message: result.message }),
    });
  };
  const columnName = (source: (typeof project.sources)[number], id: string) =>
    source.columns.find((c) => c.id === id)?.name ?? id;
  const relations = project.sourceRelations ?? [];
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
          color={notice.ok ? "green" : "red"}
          withCloseButton
          onClose={() => {
            setNotice(undefined);
          }}
          title={notice.text}
        />
      )}
      <Table aria-label={t("source.list")}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t("source.name")}</Table.Th>
            <Table.Th>{t("source.description")}</Table.Th>
            <Table.Th>{t("source.rowKey")}</Table.Th>
            <Table.Th>{t("source.columns")}</Table.Th>
            <Table.Th>{t("source.importedFrom")}</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {project.sources.map((s) => (
            <Table.Tr key={s.id}>
              <Table.Td>{s.name}</Table.Td>
              <Table.Td>
                <Text size="sm" lineClamp={2}>
                  {s.description}
                </Text>
              </Table.Td>
              <Table.Td>
                {(s.rowKey ?? []).length === 0
                  ? t("source.noRowKey")
                  : (s.rowKey ?? []).map((id) => columnName(s, id)).join(" + ")}
              </Table.Td>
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
                {canEdit && (
                  /* As in the source editor: no hiding when detached (jsdom has no layout). */
                  <Menu position="bottom-end" withinPortal hideDetached={false}>
                    <Menu.Target>
                      <ActionIcon
                        variant="subtle"
                        aria-label={t("tables.actionsOf", { name: s.name })}
                      >
                        ⋯
                      </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item
                        onClick={() => {
                          setNotice(undefined);
                          setAction({ kind: "properties", source: s });
                        }}
                      >
                        {t("tables.properties")}
                      </Menu.Item>
                      <Menu.Item
                        color="red"
                        onClick={() => {
                          setNotice(undefined);
                          setAction({ kind: "delete", source: s });
                        }}
                      >
                        {t("editor.delete")}
                      </Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                )}
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Group justify="space-between" mt="md">
        <Text fw={500}>{t("relations.title", { count: relations.length })}</Text>
        {canEdit && project.sources.length > 1 && (
          <Button
            size="xs"
            variant="light"
            onClick={() => {
              setNotice(undefined);
              setRelationAction({ kind: "new" });
            }}
          >
            {t("relations.add")}
          </Button>
        )}
      </Group>
      {relations.length === 0 ? (
        <Text size="sm" c="dimmed">
          {t(project.sources.length > 1 ? "relations.none" : "relations.oneTable")}
        </Text>
      ) : (
        <Table aria-label={t("relations.list")}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t("relations.from")}</Table.Th>
              <Table.Th>{t("relations.to")}</Table.Th>
              <Table.Th>{t("relations.cardinality")}</Table.Th>
              <Table.Th>{t("relations.usedBy")}</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {relations.map((r) => {
              const text = relationText(project, r);
              const label = t("relations.label", {
                from: text.from.table,
                to: text.to.table,
              });
              return (
                <Table.Tr key={r.id}>
                  <Table.Td>
                    {text.from.table} ({text.from.columns})
                  </Table.Td>
                  <Table.Td>
                    {text.to.table} ({text.to.columns})
                  </Table.Td>
                  <Table.Td>
                    {t(r.cardinality === "oneToOne" ? "relations.oneToOne" : "relations.manyToOne")}
                  </Table.Td>
                  <Table.Td>
                    {t("relations.references", { count: relationUses(project, r.id).length })}
                  </Table.Td>
                  <Table.Td>
                    {canEdit && (
                      <Menu position="bottom-end" withinPortal hideDetached={false}>
                        <Menu.Target>
                          <ActionIcon
                            variant="subtle"
                            aria-label={t("relations.actionsOf", { name: label })}
                          >
                            ⋯
                          </ActionIcon>
                        </Menu.Target>
                        <Menu.Dropdown>
                          <Menu.Item
                            onClick={() => {
                              setNotice(undefined);
                              setRelationAction({ kind: "edit", relation: r });
                            }}
                          >
                            {t("relations.edit")}
                          </Menu.Item>
                          <Menu.Item
                            color="red"
                            onClick={() => {
                              setNotice(undefined);
                              setRelationAction({ kind: "delete", relation: r });
                            }}
                          >
                            {t("editor.delete")}
                          </Menu.Item>
                        </Menu.Dropdown>
                      </Menu>
                    )}
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      )}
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
            setNotice({ ok: true, text });
          }}
          onCancel={() => {
            setImporting(false);
          }}
        />
      </Modal>
      <Modal
        opened={action !== undefined}
        onClose={() => {
          setAction(undefined);
        }}
        title={
          action === undefined
            ? ""
            : t(`tables.titles.${action.kind}`, { name: action.source.name })
        }
      >
        {action !== undefined && (
          <TableForm
            key={`${action.kind}/${action.source.id}`}
            action={action}
            project={project}
            versions={versions}
            busy={busy}
            onSave={(changes, done) => void save(changes, done)}
            onCancel={() => {
              setAction(undefined);
            }}
          />
        )}
      </Modal>
      <Modal
        opened={relationAction !== undefined}
        onClose={() => {
          setRelationAction(undefined);
        }}
        title={relationAction === undefined ? "" : t(`relations.titles.${relationAction.kind}`)}
        size="lg"
      >
        {relationAction !== undefined && (
          <RelationDialog
            key={
              relationAction.kind === "new"
                ? "new"
                : `${relationAction.kind}/${relationAction.relation.id}`
            }
            action={relationAction}
            project={project}
            versions={versions}
            newId={() => store.newId("sourceRelation")}
            busy={busy}
            onSave={(changes, done) => void save(changes, done)}
            onCancel={() => {
              setRelationAction(undefined);
            }}
          />
        )}
      </Modal>
    </Stack>
  );
}
