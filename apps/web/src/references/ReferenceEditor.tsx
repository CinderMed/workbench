/**
 * The editor of a reference row (F1): the role and its Reference element, the role it points to,
 * chosen among the roles the element allows (`targetProfile`), and, for a role of another table,
 * the relation the reference goes through (`via`), proposed when only one reaches the target's id.
 */
import {
  Alert,
  Badge,
  Button,
  Group,
  Modal,
  NativeSelect,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import type { ReferenceTargets } from "@cindermed/fhir-defs";
import type { Instance, MappingRow, ProjectFile } from "@cindermed/model";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { roleName } from "../grid/rows";
import { PathPicker } from "../picker/PathPicker";
import type { BrowserDefinitions } from "../validation/index-fetch";
import { loadTargets } from "./load-targets";
import {
  type ReferenceDraft,
  allows,
  linkingRelations,
  referenceCheck,
  referenceRow,
  usableRelations,
} from "./reference-logic";

export interface ReferenceEditorProps {
  readonly project: ProjectFile;
  /** The row edited, or a new reference row (its role may still be ""). */
  readonly row: MappingRow;
  /** The roles the row can write to: the table's roles. */
  readonly roles: readonly Instance[];
  readonly definitions?: () => Promise<BrowserDefinitions>;
  /** Saves the row; returns why it was not saved. */
  readonly onSave: (row: MappingRow) => Promise<string | undefined>;
  readonly onClose: () => void;
}

const draftOf = (row: MappingRow): ReferenceDraft => ({
  roleId: row.instanceId,
  path: row.path,
  targetId: row.transform.kind === "reference" ? row.transform.targetInstanceId : "",
  via: row.transform.kind === "reference" ? (row.transform.via ?? "") : "",
});

/** Targets: the loaded ones for `key` (role and path), `null` while loading, `undefined` unknown. */
interface Loaded {
  readonly key: string;
  readonly targets: ReferenceTargets | undefined;
}

export function ReferenceEditor({
  project,
  row,
  roles,
  definitions,
  onSave,
  onClose,
}: ReferenceEditorProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<ReferenceDraft>(() => draftOf(row));
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [loaded, setLoaded] = useState<Loaded>();
  const role = project.instances.find((i) => i.id === draft.roleId);
  const key = role === undefined ? "" : `${role.id}|${draft.path.trim()}`;

  useEffect(() => {
    if (definitions === undefined || role === undefined || draft.path.trim() === "") return;
    let current = true;
    const path = draft.path.trim();
    void definitions().then(async (found) => {
      const targets = "defs" in found ? await loadTargets(found, role, path) : undefined;
      if (current) setLoaded({ key, targets });
    });
    return () => {
      current = false;
    };
  }, [definitions, role, draft.path, key]);

  const targets = loaded?.key === key ? loaded.targets : undefined;
  const checked = definitions !== undefined && loaded?.key === key && targets !== undefined;
  const check = referenceCheck(project, draft, targets);
  const target = project.instances.find((i) => i.id === draft.targetId);
  const choices = project.instances.filter(
    (i) => i.id !== draft.roleId && (targets === undefined || allows(targets, i.resourceType)),
  );
  const relations =
    role === undefined || target === undefined || role.sourceId === target.sourceId
      ? []
      : linkingRelations(project, role, target);
  const columnNames = (ids: readonly string[]) =>
    ids
      .map((id) => project.sources.flatMap((s) => s.columns).find((c) => c.id === id)?.name ?? id)
      .join(", ");
  const tableName = (id: string) => project.sources.find((s) => s.id === id)?.name ?? id;

  /** A new target: the relation is proposed when only one reaches its id. */
  const chooseTarget = (targetId: string) => {
    const next = project.instances.find((i) => i.id === targetId);
    const usable =
      role === undefined || next === undefined || next.sourceId === role.sourceId
        ? []
        : usableRelations(project, role, next);
    setDraft({ ...draft, targetId, via: usable.length === 1 ? (usable[0]?.id ?? "") : "" });
  };

  const submit = async () => {
    const [first] = check.errors;
    if (first !== undefined) {
      setError(t(`references.errors.${first}`));
      return;
    }
    setSaving(true);
    const failed = await onSave(referenceRow(row, draft));
    setSaving(false);
    setError(failed);
  };

  return (
    <Modal opened onClose={onClose} title={t("references.editor.title", { code: row.code })}>
      <Stack gap="sm">
        <NativeSelect
          label={t("references.editor.role")}
          value={draft.roleId}
          data={[
            { value: "", label: t("transforms.choose") },
            ...roles.map((r) => ({ value: r.id, label: roleName(r) })),
          ]}
          onChange={(e) => {
            setDraft({ ...draft, roleId: e.currentTarget.value, targetId: "", via: "" });
          }}
        />
        <Group gap="xs" align="flex-end" wrap="nowrap">
          <TextInput
            label={t("references.editor.element")}
            description={t("references.editor.elementHint")}
            placeholder="subject"
            ff="monospace"
            style={{ flex: 1 }}
            value={draft.path}
            onChange={(e) => {
              setDraft({ ...draft, path: e.currentTarget.value });
            }}
          />
          {definitions !== undefined && role !== undefined && (
            <Button
              variant="light"
              onClick={() => {
                setPicking(true);
              }}
            >
              {t("references.editor.choose")}
            </Button>
          )}
        </Group>
        <NativeSelect
          label={t("references.editor.target")}
          value={draft.targetId}
          data={[
            { value: "", label: t("transforms.choose") },
            ...choices.map((r) => ({
              value: r.id,
              label:
                r.sourceId === role?.sourceId
                  ? roleName(r)
                  : t("references.editor.otherTable", {
                      role: roleName(r),
                      table: tableName(r.sourceId),
                    }),
            })),
            // The current target stays listed even when the element does not allow it.
            ...(target !== undefined && !choices.includes(target)
              ? [{ value: target.id, label: roleName(target) }]
              : []),
          ]}
          onChange={(e) => {
            chooseTarget(e.currentTarget.value);
          }}
        />
        {draft.path.trim() !== "" && role !== undefined && (
          <Group gap="xs">
            {checked ? (
              <Text size="xs" c="dimmed">
                {t("references.editor.allowed", {
                  types: targets.any
                    ? t("references.editor.any")
                    : targets.resourceTypes.join(", "),
                })}
              </Text>
            ) : (
              <Badge color="gray" variant="light">
                {t("references.editor.notChecked")}
              </Badge>
            )}
          </Group>
        )}
        {relations.length > 0 || (target !== undefined && target.sourceId !== role?.sourceId) ? (
          <NativeSelect
            label={t("references.editor.via")}
            description={t("references.editor.viaHint", {
              from: tableName(role?.sourceId ?? ""),
              to: tableName(target?.sourceId ?? ""),
            })}
            value={draft.via}
            data={[
              { value: "", label: t("transforms.choose") },
              ...relations.map((r) => ({
                value: r.id,
                label: t("references.editor.relation", {
                  from: columnNames(r.from.columnIds),
                  to: columnNames(r.to.columnIds),
                }),
              })),
            ]}
            onChange={(e) => {
              setDraft({ ...draft, via: e.currentTarget.value });
            }}
          />
        ) : null}
        {check.errors
          .filter((e) => !["roleRequired", "pathRequired", "targetRequired"].includes(e))
          .map((e) => (
            <Text key={e} size="sm" c="red">
              {t(`references.errors.${e}`)}
            </Text>
          ))}
        {check.notDetermined && role !== undefined && target !== undefined && (
          <Alert
            color="yellow"
            title={t("references.editor.notDetermined", {
              role: roleName(role),
              target: roleName(target),
            })}
          />
        )}
        {row.transform.kind === "reference" && row.transform.auto === true && (
          <Text size="xs" c="dimmed">
            {t("references.editor.wasAuto")}
          </Text>
        )}
        {error !== undefined && <Alert color="red">{error}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("references.editor.cancel")}
          </Button>
          <Button loading={saving} onClick={() => void submit()}>
            {t("references.editor.save")}
          </Button>
        </Group>
      </Stack>
      {picking && role !== undefined && definitions !== undefined && (
        <PathPicker
          role={role}
          {...(draft.path.trim() === "" ? {} : { current: draft.path.trim() })}
          definitions={definitions}
          onClose={() => {
            setPicking(false);
          }}
          onPick={(path) => {
            setDraft({ ...draft, path });
            setPicking(false);
          }}
        />
      )}
    </Modal>
  );
}
