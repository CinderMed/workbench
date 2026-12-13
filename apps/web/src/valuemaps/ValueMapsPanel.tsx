/**
 * The value maps of the project (E1, #44), in their own tab: each map with its target, its
 * entries and the rows that use it. A map is created, edited and deleted here; the grid opens the
 * same editor from the Values cell of a row that uses a map.
 */
import { ActionIcon, Alert, Button, Group, Menu, Modal, Stack, Table, Text } from "@mantine/core";
import type { ProjectFile, ValueMap } from "@cindermed/model";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Loaded, ProjectStore, StoreChange } from "../storage/project-store";
import type { CodeSearch } from "./CodeSearchPanel";
import { ValueMapEditor } from "./ValueMapEditor";
import { deleteValueMap, valueMapUses } from "./value-map-edit";

export interface ValueMapsPanelProps {
  readonly project: ProjectFile;
  readonly versions: ReadonlyMap<string, string>;
  readonly store: Pick<ProjectStore, "apply" | "newId">;
  readonly onLoaded: (loaded: Loaded) => void;
  /** The code search of the value map editor (E2, the signed-in app). */
  readonly codeSearch?: CodeSearch | undefined;
}

type Action = { kind: "new" } | { kind: "edit" | "delete"; valueMap: ValueMap };

export function ValueMapsPanel({
  project,
  versions,
  store,
  onLoaded,
  codeSearch,
}: ValueMapsPanelProps) {
  const { t } = useTranslation();
  const [action, setAction] = useState<Action>();
  const [notice, setNotice] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);

  /** Saves the changes: undefined when saved, else why not (a conflict reloads). */
  const save = async (changes: StoreChange[]): Promise<string | undefined> => {
    let result;
    try {
      result = await store.apply(changes);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    if (result.ok) {
      onLoaded(result);
      return undefined;
    }
    if (result.reason === "invalid") return result.results.map((r) => r.message).join("; ");
    if (result.reason === "conflict") {
      onLoaded(result.current);
      return t("grid.conflict");
    }
    return t("grid.notSaved", { message: result.message });
  };
  const saveAndClose = async (changes: StoreChange[], done: string) => {
    const failed = await save(changes);
    if (failed === undefined) {
      setAction(undefined);
      setNotice({ ok: true, text: done });
    }
    return failed;
  };
  const remove = async (valueMap: ValueMap) => {
    setBusy(true);
    const failed = await saveAndClose(
      [deleteValueMap(valueMap, versions)],
      t("valueMaps.deleted", { name: valueMap.name }),
    );
    setBusy(false);
    if (failed !== undefined) {
      setAction(undefined);
      setNotice({ ok: false, text: failed });
    }
  };

  const maps = [...project.valueMaps].sort((a, b) => a.name.localeCompare(b.name));
  const deleting = action?.kind === "delete" ? action.valueMap : undefined;
  const deletingUses = deleting === undefined ? 0 : valueMapUses(project, deleting.id).length;

  return (
    <Stack gap="sm">
      <Group justify="space-between">
        <Text fw={500}>{t("valueMaps.title", { count: maps.length })}</Text>
        <Button
          size="xs"
          variant="light"
          onClick={() => {
            setNotice(undefined);
            setAction({ kind: "new" });
          }}
        >
          {t("valueMaps.add")}
        </Button>
      </Group>
      {notice !== undefined && (
        <Alert color={notice.ok ? "green" : "red"} py={4} role={notice.ok ? "status" : "alert"}>
          {notice.text}
        </Alert>
      )}
      {maps.length === 0 ? (
        <Text size="sm" c="dimmed">
          {t("valueMaps.none")}
        </Text>
      ) : (
        <Table aria-label={t("valueMaps.list")}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t("valueMaps.name")}</Table.Th>
              <Table.Th>{t("valueMaps.target")}</Table.Th>
              <Table.Th>{t("valueMaps.entries")}</Table.Th>
              <Table.Th>{t("valueMaps.usedBy")}</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {maps.map((valueMap) => {
              const uses = valueMapUses(project, valueMap.id);
              return (
                <Table.Tr key={valueMap.id}>
                  <Table.Td>
                    <Text size="sm" fw={500}>
                      {valueMap.name}
                    </Text>
                    {valueMap.description !== undefined && (
                      <Text size="xs" c="dimmed" lineClamp={1}>
                        {valueMap.description}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>{t(`valueMaps.targets.${valueMap.target}`)}</Table.Td>
                  <Table.Td>{valueMap.entries.length}</Table.Td>
                  <Table.Td>
                    {uses.length === 0
                      ? t("valueMaps.notUsed")
                      : [...new Set(uses.map((u) => u.row.code))].join(", ")}
                  </Table.Td>
                  <Table.Td>
                    <Menu position="bottom-end" withinPortal hideDetached={false}>
                      <Menu.Target>
                        <ActionIcon
                          variant="subtle"
                          aria-label={t("valueMaps.actionsOf", { name: valueMap.name })}
                        >
                          ⋯
                        </ActionIcon>
                      </Menu.Target>
                      <Menu.Dropdown>
                        <Menu.Item
                          onClick={() => {
                            setNotice(undefined);
                            setAction({ kind: "edit", valueMap });
                          }}
                        >
                          {t("valueMaps.edit")}
                        </Menu.Item>
                        <Menu.Item
                          color="red"
                          onClick={() => {
                            setNotice(undefined);
                            setAction({ kind: "delete", valueMap });
                          }}
                        >
                          {t("editor.delete")}
                        </Menu.Item>
                      </Menu.Dropdown>
                    </Menu>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      )}
      {(action?.kind === "new" || action?.kind === "edit") && (
        <ValueMapEditor
          key={action.kind === "new" ? "new" : action.valueMap.id}
          project={project}
          versions={versions}
          {...(action.kind === "edit" ? { valueMap: action.valueMap } : {})}
          newId={() => store.newId("valueMap")}
          codeSearch={codeSearch}
          onSave={(changes) => saveAndClose(changes, t("valueMaps.saved"))}
          onClose={() => {
            setAction(undefined);
          }}
        />
      )}
      <Modal
        opened={deleting !== undefined}
        onClose={() => {
          setAction(undefined);
        }}
        title={t("valueMaps.deleteTitle")}
      >
        {deleting !== undefined && (
          <Stack gap="sm">
            <Text>{t("valueMaps.deleteConfirm", { name: deleting.name })}</Text>
            {deletingUses > 0 && (
              <Alert color="yellow" title={t("valueMaps.deleteUses", { count: deletingUses })} />
            )}
            <Group justify="flex-end" gap="xs">
              <Button
                variant="default"
                onClick={() => {
                  setAction(undefined);
                }}
              >
                {t("columns.cancel")}
              </Button>
              <Button color="red" loading={busy} onClick={() => void remove(deleting)}>
                {t("editor.delete")}
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}
