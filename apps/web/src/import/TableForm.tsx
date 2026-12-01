/**
 * The dialogs on a whole table (B11): its properties (name, description, row key) and its
 * deletion, with what uses it shown first.
 */
import { Alert, Button, Checkbox, Group, Stack, Text, TextInput, Textarea } from "@mantine/core";
import type { ProjectFile, Source } from "@cindermed/model";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { StoreChange } from "../storage/project-store";
import {
  chosenKey,
  deleteTable,
  keyChanged,
  tableNameIssue,
  tableUses,
  updateTable,
} from "./table-edit";

export type TableAction =
  { kind: "properties"; source: Source } | { kind: "delete"; source: Source };

export interface TableFormProps {
  readonly action: TableAction;
  readonly project: ProjectFile;
  readonly versions: ReadonlyMap<string, string>;
  readonly busy: boolean;
  readonly onSave: (changes: StoreChange[], done: string) => void;
  readonly onCancel: () => void;
}

export function TableForm({ action, project, versions, busy, onSave, onCancel }: TableFormProps) {
  const { t } = useTranslation();
  const { source } = action;
  const [name, setName] = useState(source.name);
  const [description, setDescription] = useState(source.description ?? "");
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set(source.rowKey ?? []));
  const uses = tableUses(project, source);
  const useCount = uses.mappings.length + uses.instances.length + uses.relations.length;

  const buttons = (label: string, disabled: boolean, onClick: () => void, danger = false) => (
    <Group justify="flex-end" gap="xs" mt="sm">
      <Button variant="default" onClick={onCancel}>
        {t("columns.cancel")}
      </Button>
      <Button
        {...(danger ? { color: "red" } : {})}
        loading={busy}
        disabled={disabled}
        onClick={onClick}
      >
        {label}
      </Button>
    </Group>
  );

  if (action.kind === "delete") {
    const last = project.sources.length === 1;
    return (
      <Stack gap="sm">
        <Text>
          {t("tables.deleteConfirm", { name: source.name, count: source.columns.length })}
        </Text>
        {last && <Alert color="red" title={t("tables.lastTable")} />}
        {!last && useCount > 0 && (
          <Alert
            color="yellow"
            title={t("tables.deleteUses", {
              rows: uses.mappings.length,
              roles: uses.instances.length,
              relations: uses.relations.length,
            })}
          />
        )}
        {buttons(
          t("editor.delete"),
          last,
          () => {
            onSave([deleteTable(source, versions)], t("tables.deleted", { name: source.name }));
          },
          true,
        )}
      </Stack>
    );
  }

  const issue = tableNameIssue(project, name, source.id);
  const rowKey = chosenKey(source, checked);
  const changedKey = keyChanged(source.rowKey, rowKey);
  return (
    <Stack gap="sm">
      <TextInput
        label={t("tables.name")}
        value={name}
        onChange={(e) => {
          setName(e.currentTarget.value);
        }}
        error={issue === undefined ? undefined : t(`tables.issues.${issue}`)}
      />
      <Textarea
        label={t("tables.description")}
        description={t("import.descriptionHint")}
        rows={2}
        value={description}
        onChange={(e) => {
          setDescription(e.currentTarget.value);
        }}
      />
      <Stack gap={4}>
        <Text size="sm" fw={500}>
          {t("tables.rowKey")}
        </Text>
        <Text size="xs" c="dimmed">
          {t("tables.rowKeyHint")}
        </Text>
        {source.columns.map((c) => (
          <Checkbox
            key={c.id}
            label={c.name}
            aria-label={t("tables.keyOf", { name: c.name })}
            checked={checked.has(c.id)}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              setChecked((current) => {
                const next = new Set(current);
                if (on) next.add(c.id);
                else next.delete(c.id);
                return next;
              });
            }}
          />
        ))}
        <Text size="sm">
          {rowKey.length === 0
            ? t("import.noRowKey")
            : t("import.rowKeyIs", {
                columns: rowKey
                  .map((id) => source.columns.find((c) => c.id === id)?.name ?? id)
                  .join(" + "),
              })}
        </Text>
      </Stack>
      {changedKey && useCount > 0 && <Alert color="yellow" title={t("tables.keyChangesIds")} />}
      {name !== source.name && useCount > 0 && (
        <Alert color="blue" title={t("tables.renameUses", { count: useCount })} />
      )}
      {buttons(t("tables.save"), issue !== undefined, () => {
        onSave(
          [updateTable(source, { name, description, rowKey }, versions)],
          t("tables.saved", { name }),
        );
      })}
    </Stack>
  );
}
