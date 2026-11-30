/**
 * The column dictionary of a table (B4, B5): every column with its type, label, section and
 * semantic description, the columns without a description flagged, and an editor for one column:
 * type and its formats, label, section, description, missing values and allowed values (edited,
 * added one by one or pasted as `1, yes | 0, no`). The table's time zone is edited here too.
 */
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Drawer,
  Group,
  NativeSelect,
  Stack,
  Table,
  TagsInput,
  Text,
  TextInput,
  Textarea,
  Title,
} from "@mantine/core";
import {
  type Column,
  type ColumnType,
  type Source,
  isKnownTimeZone,
  objectKey,
} from "@cindermed/model";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Loaded, ProjectStore, StoreChange, StoreResult } from "../storage/project-store";
import {
  type AllowedValue,
  addValues,
  cleanColumn,
  columnIssues,
  parsePastedValues,
  withType,
} from "./column-edit";

const TYPES: readonly ColumnType[] = [
  "string",
  "integer",
  "decimal",
  "date",
  "dateTime",
  "boolean",
  "categorical",
  "multipleChoice",
];

export interface ColumnDictionaryProps {
  readonly source: Source;
  readonly versions: ReadonlyMap<string, string>;
  readonly store: Pick<ProjectStore, "apply">;
  readonly onLoaded: (loaded: Loaded) => void;
  readonly canEdit: boolean;
  readonly onBack: () => void;
}

/** Whether a column lacks its semantic description (B4 flags them). */
const undescribed = (column: Column) => (column.description ?? "").trim() === "";

export function ColumnDictionary({
  source,
  versions,
  store,
  onLoaded,
  canEdit,
  onBack,
}: ColumnDictionaryProps) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<Column>();
  const [zone, setZone] = useState(source.timeZone ?? "");
  const [notice, setNotice] = useState<{ ok: boolean; text: string }>();
  const missing = source.columns.filter(undescribed).length;
  const section = (id: string | undefined) => source.sections?.find((s) => s.id === id)?.name ?? "";

  /** Saves changes and says how it went. */
  const save = async (changes: StoreChange[], done: string): Promise<boolean> => {
    let result: StoreResult;
    try {
      result = await store.apply(changes);
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
      return false;
    }
    if (result.ok) {
      onLoaded(result);
      setNotice({ ok: true, text: done });
      return true;
    }
    if (result.reason === "conflict") onLoaded(result.current);
    setNotice({
      ok: false,
      text:
        result.reason === "invalid"
          ? result.results.map((r) => r.message).join("; ")
          : result.reason === "conflict"
            ? t("grid.conflict")
            : t("grid.notSaved", { message: result.message }),
    });
    return false;
  };

  const saveZone = () => {
    const value: Source = { ...source };
    if (zone.trim() === "") delete value.timeZone;
    else value.timeZone = zone.trim();
    const version = versions.get(objectKey("source", source.id));
    void save(
      [
        {
          op: "update",
          kind: "source",
          id: source.id,
          value,
          ...(version === undefined ? {} : { readVersion: version }),
        },
      ],
      t("columns.zoneSaved", { name: source.name }),
    );
  };
  const zoneChanged = zone.trim() !== (source.timeZone ?? "");
  const zoneValid = zone.trim() === "" || isKnownTimeZone(zone.trim());

  return (
    <Stack gap="sm">
      <Group justify="space-between">
        <Group gap="xs">
          <Button variant="subtle" size="xs" onClick={onBack}>
            {t("columns.back")}
          </Button>
          <Title order={4}>{t("columns.title", { name: source.name })}</Title>
        </Group>
        <Badge color={missing > 0 ? "yellow" : "green"} variant="light">
          {missing > 0 ? t("columns.undescribed", { count: missing }) : t("columns.allDescribed")}
        </Badge>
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
      <Group align="flex-end" gap="xs">
        <TextInput
          label={t("columns.tableZone")}
          description={t("import.timeZoneHint")}
          placeholder="Europe/Rome"
          value={zone}
          readOnly={!canEdit}
          error={zoneValid ? undefined : t("columns.issues.timeZoneUnknown")}
          onChange={(e) => {
            setZone(e.currentTarget.value);
          }}
          w={420}
        />
        {canEdit && (
          <Button size="xs" disabled={!zoneChanged || !zoneValid} onClick={saveZone}>
            {t("columns.save")}
          </Button>
        )}
      </Group>
      <Table aria-label={t("columns.list", { name: source.name })} highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t("columns.name")}</Table.Th>
            <Table.Th>{t("columns.label")}</Table.Th>
            <Table.Th>{t("columns.type")}</Table.Th>
            <Table.Th>{t("columns.section")}</Table.Th>
            <Table.Th>{t("columns.description")}</Table.Th>
            <Table.Th>{t("columns.values")}</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {source.columns.map((c) => (
            <Table.Tr key={c.id}>
              <Table.Td ff="monospace">{c.name}</Table.Td>
              <Table.Td>{c.label}</Table.Td>
              <Table.Td>{t(`grid.dataType.${c.dataType}`)}</Table.Td>
              <Table.Td>{section(c.sectionId)}</Table.Td>
              <Table.Td>
                {undescribed(c) ? (
                  <Badge color="yellow" variant="light">
                    {t("columns.noDescription")}
                  </Badge>
                ) : (
                  <Text size="sm" lineClamp={2}>
                    {c.description}
                  </Text>
                )}
              </Table.Td>
              <Table.Td>{c.allowedValues?.length ?? ""}</Table.Td>
              <Table.Td>
                <Button
                  size="xs"
                  variant="subtle"
                  aria-label={t(canEdit ? "columns.editOne" : "columns.viewOne", { name: c.name })}
                  onClick={() => {
                    setNotice(undefined);
                    setEditing(c);
                  }}
                >
                  {canEdit ? t("columns.edit") : t("columns.view")}
                </Button>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Drawer
        opened={editing !== undefined}
        onClose={() => {
          setEditing(undefined);
        }}
        position="right"
        size="xl"
        title={editing === undefined ? "" : t("columns.editorTitle", { name: editing.name })}
      >
        {editing !== undefined && (
          <ColumnEditor
            key={editing.id}
            column={editing}
            source={source}
            canEdit={canEdit}
            onCancel={() => {
              setEditing(undefined);
            }}
            onSave={async (value) => {
              const version = versions.get(objectKey("column", value.id));
              const saved = await save(
                [
                  {
                    op: "update",
                    kind: "column",
                    id: value.id,
                    value,
                    ...(version === undefined ? {} : { readVersion: version }),
                  },
                ],
                t("columns.saved", { name: value.name }),
              );
              if (saved) setEditing(undefined);
            }}
          />
        )}
      </Drawer>
    </Stack>
  );
}

interface ColumnEditorProps {
  readonly column: Column;
  readonly source: Source;
  readonly canEdit: boolean;
  readonly onCancel: () => void;
  readonly onSave: (column: Column) => Promise<void>;
}

function ColumnEditor({ column, source, canEdit, onCancel, onSave }: ColumnEditorProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Column>(column);
  const [pasted, setPasted] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (change: Partial<Column>) => {
    setDraft((d) => ({ ...d, ...change }));
  };
  const values: readonly AllowedValue[] = draft.allowedValues ?? [];
  const setValues = (next: readonly AllowedValue[]) => {
    set({ allowedValues: [...next] });
  };
  const cleaned = cleanColumn(draft);
  const issues = columnIssues(cleaned);
  const ro = !canEdit;

  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed" ff="monospace">
        {column.originalName === undefined
          ? column.name
          : t("columns.originalName", { name: column.name, original: column.originalName })}
      </Text>
      <TextInput
        label={t("columns.label")}
        value={draft.label ?? ""}
        readOnly={ro}
        onChange={(e) => {
          set({ label: e.currentTarget.value });
        }}
      />
      <Textarea
        label={t("columns.description")}
        description={t("columns.descriptionHint")}
        rows={4}
        value={draft.description ?? ""}
        readOnly={ro}
        onChange={(e) => {
          set({ description: e.currentTarget.value });
        }}
      />
      <Group grow align="flex-start">
        <NativeSelect
          label={t("columns.type")}
          value={draft.dataType}
          disabled={ro}
          data={TYPES.map((type) => ({ value: type, label: t(`grid.dataType.${type}`) }))}
          onChange={(e) => {
            const type = e.currentTarget.value as ColumnType;
            setDraft((d) => withType(d, type));
          }}
        />
        <NativeSelect
          label={t("columns.section")}
          value={draft.sectionId ?? ""}
          disabled={ro}
          data={[
            { value: "", label: t("columns.noSection") },
            ...(source.sections ?? []).map((s) => ({ value: s.id, label: s.name })),
          ]}
          onChange={(e) => {
            set({ sectionId: e.currentTarget.value });
          }}
        />
      </Group>
      {(draft.dataType === "date" || draft.dataType === "dateTime") && (
        <TextInput
          label={t("columns.dateFormat")}
          description={t("columns.dateFormatHint")}
          placeholder={draft.dataType === "date" ? "yyyy-MM-dd" : "yyyy-MM-ddTHH:mm:ss"}
          value={draft.dateFormat ?? ""}
          readOnly={ro}
          onChange={(e) => {
            set({ dateFormat: e.currentTarget.value });
          }}
        />
      )}
      {draft.dataType === "dateTime" && (
        <TextInput
          label={t("columns.timeZone")}
          description={t("columns.timeZoneHint", { zone: source.timeZone ?? t("columns.none") })}
          placeholder={source.timeZone ?? "Europe/Rome"}
          value={draft.timeZone ?? ""}
          readOnly={ro}
          onChange={(e) => {
            set({ timeZone: e.currentTarget.value });
          }}
        />
      )}
      {draft.dataType === "decimal" && (
        <NativeSelect
          label={t("columns.decimalSeparator")}
          value={draft.decimalSeparator ?? "."}
          disabled={ro}
          data={[
            { value: ".", label: t("columns.point") },
            { value: ",", label: t("columns.comma") },
          ]}
          onChange={(e) => {
            set({ decimalSeparator: e.currentTarget.value === "," ? "," : "." });
          }}
        />
      )}
      {draft.multiValue?.encoding === "delimited" && (
        <TextInput
          label={t("columns.separator")}
          description={t("columns.separatorHint")}
          value={draft.multiValue.separator}
          readOnly={ro}
          onChange={(e) => {
            set({ multiValue: { encoding: "delimited", separator: e.currentTarget.value } });
          }}
          w={240}
        />
      )}
      <TagsInput
        label={t("columns.missingValues")}
        description={t("columns.missingValuesHint")}
        value={draft.missingValues ?? []}
        readOnly={ro}
        onChange={(next) => {
          set({ missingValues: next });
        }}
      />

      <Text fw={500} size="sm">
        {t("columns.allowedValues", { count: values.length })}
      </Text>
      {values.length > 0 && (
        <Table aria-label={t("columns.valuesTable")} fz="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t("columns.code")}</Table.Th>
              <Table.Th>{t("columns.valueLabel")}</Table.Th>
              <Table.Th>{t("columns.valueDescription")}</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {values.map((v, i) => {
              const update = (change: Partial<AllowedValue>) => {
                setValues(values.map((x, j) => (j === i ? { ...x, ...change } : x)));
              };
              return (
                <Table.Tr key={i}>
                  <Table.Td>
                    <TextInput
                      size="xs"
                      aria-label={t("columns.codeOf", { index: i + 1 })}
                      value={v.code}
                      readOnly={ro}
                      onChange={(e) => {
                        update({ code: e.currentTarget.value });
                      }}
                    />
                  </Table.Td>
                  <Table.Td>
                    <TextInput
                      size="xs"
                      aria-label={t("columns.labelOf", { index: i + 1 })}
                      value={v.label ?? ""}
                      readOnly={ro}
                      onChange={(e) => {
                        update({ label: e.currentTarget.value });
                      }}
                    />
                  </Table.Td>
                  <Table.Td>
                    <TextInput
                      size="xs"
                      aria-label={t("columns.descriptionOf", { index: i + 1 })}
                      value={v.description ?? ""}
                      readOnly={ro}
                      onChange={(e) => {
                        update({ description: e.currentTarget.value });
                      }}
                    />
                  </Table.Td>
                  <Table.Td>
                    {canEdit && (
                      <ActionIcon
                        variant="subtle"
                        color="red"
                        aria-label={t("columns.removeValue", { code: v.code })}
                        onClick={() => {
                          setValues(values.filter((_, j) => j !== i));
                        }}
                      >
                        ×
                      </ActionIcon>
                    )}
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      )}
      {canEdit && (
        <>
          <Group gap="xs">
            <Button
              size="xs"
              variant="light"
              onClick={() => {
                setValues([...values, { code: "" }]);
              }}
            >
              {t("columns.addValue")}
            </Button>
          </Group>
          <Textarea
            label={t("columns.paste")}
            description={t("columns.pasteHint")}
            placeholder="1, yes | 0, no"
            rows={2}
            value={pasted}
            onChange={(e) => {
              setPasted(e.currentTarget.value);
            }}
          />
          <Group gap="xs">
            <Button
              size="xs"
              variant="light"
              disabled={parsePastedValues(pasted).length === 0}
              onClick={() => {
                setValues(addValues(values, parsePastedValues(pasted)));
                setPasted("");
              }}
            >
              {t("columns.addPasted")}
            </Button>
            <Button
              size="xs"
              variant="default"
              disabled={parsePastedValues(pasted).length === 0}
              onClick={() => {
                setValues(parsePastedValues(pasted));
                setPasted("");
              }}
            >
              {t("columns.replacePasted")}
            </Button>
          </Group>
        </>
      )}
      {issues.map((issue) => (
        <Alert key={issue} color="red" title={t(`columns.issues.${issue}`)} py={6} />
      ))}
      <Group justify="flex-end" gap="xs">
        <Button variant="default" onClick={onCancel}>
          {canEdit ? t("columns.cancel") : t("columns.close")}
        </Button>
        {canEdit && (
          <Button
            loading={saving}
            disabled={issues.length > 0}
            onClick={() => {
              setSaving(true);
              void onSave(cleaned).finally(() => {
                setSaving(false);
              });
            }}
          >
            {t("columns.save")}
          </Button>
        )}
      </Group>
    </Stack>
  );
}
