/**
 * The dialogs on a relation between tables (B11): a new relation, its edit and its deletion. Two
 * tables are chosen (the one that points and the one pointed to), then their columns are paired,
 * proposed from the key of the table pointed to.
 */
import {
  ActionIcon,
  Alert,
  Button,
  Group,
  NativeSelect,
  SegmentedControl,
  Stack,
  Text,
} from "@mantine/core";
import type { ProjectFile, SourceRelation } from "@cindermed/model";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { StoreChange } from "../storage/project-store";
import {
  type RelationForm,
  createRelation,
  deleteRelation,
  newRelationForm,
  proposedPairs,
  relationCheck,
  relationFormOf,
  relationOf,
  relationText,
  relationUses,
  unreachableRoles,
  updateRelation,
} from "./relation-edit";

export type RelationAction =
  | { kind: "new" }
  | { kind: "edit"; relation: SourceRelation }
  | { kind: "delete"; relation: SourceRelation };

export interface RelationDialogProps {
  readonly action: RelationAction;
  readonly project: ProjectFile;
  readonly versions: ReadonlyMap<string, string>;
  readonly newId: () => string;
  readonly busy: boolean;
  readonly onSave: (changes: StoreChange[], done: string) => void;
  readonly onCancel: () => void;
}

export function RelationDialog({
  action,
  project,
  versions,
  newId,
  busy,
  onSave,
  onCancel,
}: RelationDialogProps) {
  const { t } = useTranslation();
  const [form, setForm] = useState<RelationForm>(() =>
    action.kind === "new" ? newRelationForm(project) : relationFormOf(action.relation),
  );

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
    const text = relationText(project, action.relation);
    const uses = relationUses(project, action.relation.id).length;
    return (
      <Stack gap="sm">
        <Text>{t("relations.deleteConfirm", sentence(text))}</Text>
        {uses > 0 && <Alert color="yellow" title={t("relations.deleteUses", { count: uses })} />}
        {buttons(
          t("editor.delete"),
          false,
          () => {
            onSave([deleteRelation(action.relation, versions)], t("relations.deleted"));
          },
          true,
        )}
      </Stack>
    );
  }

  const relationId = action.kind === "edit" ? action.relation.id : undefined;
  const check = relationCheck(project, form, relationId);
  const from = project.sources.find((s) => s.id === form.fromSourceId);
  const to = project.sources.find((s) => s.id === form.toSourceId);
  const tables = project.sources.map((s) => ({ value: s.id, label: s.name }));
  const choose = (label: string) => ({ value: "", label });
  const unreachable = unreachableRoles(project, form);
  const uses = relationId === undefined ? 0 : relationUses(project, relationId).length;
  const setTables = (fromSourceId: string, toSourceId: string) => {
    setForm({
      ...form,
      fromSourceId,
      toSourceId,
      pairs: proposedPairs(project, fromSourceId, toSourceId),
    });
  };
  const setPair = (i: number, side: "from" | "to", id: string) => {
    setForm({ ...form, pairs: form.pairs.map((p, k) => (k === i ? { ...p, [side]: id } : p)) });
  };

  return (
    <Stack gap="sm">
      <Group grow align="flex-start">
        <NativeSelect
          label={t("relations.from")}
          description={t("relations.fromHint")}
          value={form.fromSourceId}
          data={tables}
          onChange={(e) => {
            setTables(e.currentTarget.value, form.toSourceId);
          }}
        />
        <NativeSelect
          label={t("relations.to")}
          description={t("relations.toHint")}
          value={form.toSourceId}
          data={tables}
          onChange={(e) => {
            setTables(form.fromSourceId, e.currentTarget.value);
          }}
        />
      </Group>
      <Stack gap={4} role="group" aria-label={t("relations.pairs")}>
        <Text size="sm" fw={500}>
          {t("relations.pairs")}
        </Text>
        <Text size="xs" c="dimmed">
          {t("relations.pairsHint")}
        </Text>
        {form.pairs.map((pair, i) => {
          const n = String(i + 1);
          const issue = check.pairs[i];
          return (
            <Stack key={i} gap={2}>
              <Group gap="xs" wrap="nowrap">
                <NativeSelect
                  aria-label={t("relations.fromColumn", { n })}
                  style={{ flex: 1 }}
                  value={pair.from}
                  data={[
                    choose(t("relations.chooseColumn")),
                    ...(from?.columns ?? []).map((c) => ({ value: c.id, label: c.name })),
                  ]}
                  onChange={(e) => {
                    setPair(i, "from", e.currentTarget.value);
                  }}
                />
                <Text aria-hidden>→</Text>
                <NativeSelect
                  aria-label={t("relations.toColumn", { n })}
                  style={{ flex: 1 }}
                  value={pair.to}
                  data={[
                    choose(t("relations.chooseColumn")),
                    ...(to?.columns ?? []).map((c) => ({ value: c.id, label: c.name })),
                  ]}
                  onChange={(e) => {
                    setPair(i, "to", e.currentTarget.value);
                  }}
                />
                <ActionIcon
                  variant="subtle"
                  color="red"
                  aria-label={t("relations.removePair", { n })}
                  onClick={() => {
                    setForm({ ...form, pairs: form.pairs.filter((_, k) => k !== i) });
                  }}
                >
                  ×
                </ActionIcon>
              </Group>
              {issue !== undefined && (
                <Text size="xs" c="red">
                  {t(`relations.issues.${issue}`)}
                </Text>
              )}
            </Stack>
          );
        })}
        <Group>
          <Button
            size="xs"
            variant="subtle"
            onClick={() => {
              setForm({ ...form, pairs: [...form.pairs, { from: "", to: "" }] });
            }}
          >
            {t("relations.addPair")}
          </Button>
        </Group>
      </Stack>
      <Stack gap={4}>
        <Text size="sm" fw={500}>
          {t("relations.cardinality")}
        </Text>
        <SegmentedControl
          aria-label={t("relations.cardinality")}
          value={form.cardinality}
          data={[
            { value: "manyToOne", label: t("relations.manyToOne") },
            { value: "oneToOne", label: t("relations.oneToOne") },
          ]}
          onChange={(value) => {
            setForm({ ...form, cardinality: value === "oneToOne" ? "oneToOne" : "manyToOne" });
          }}
        />
      </Stack>
      {check.issues
        .filter((issue) => !check.pairs.includes(issue))
        .map((issue) => (
          <Text key={issue} size="sm" c="red">
            {t(`relations.issues.${issue}`)}
          </Text>
        ))}
      {check.issues.length === 0 && unreachable.length > 0 && (
        <Alert
          color="yellow"
          title={t("relations.unreachable", {
            roles: unreachable.map((r) => `${r.resourceType}[${String(r.index)}]`).join(", "),
            table: to?.name ?? "",
          })}
        />
      )}
      {uses > 0 && <Alert color="blue" title={t("relations.editUses", { count: uses })} />}
      {buttons(t("relations.save"), check.issues.length > 0, () => {
        const relation = relationOf(form, relationId ?? newId());
        onSave(
          [
            relationId === undefined
              ? createRelation(relation)
              : updateRelation(relation, versions),
          ],
          t("relations.saved"),
        );
      })}
    </Stack>
  );
}

/** The words of a relation for a sentence: tables and their columns. */
function sentence(text: ReturnType<typeof relationText>) {
  return {
    from: text.from.table,
    fromColumns: text.from.columns,
    to: text.to.table,
    toColumns: text.to.columns,
  };
}
