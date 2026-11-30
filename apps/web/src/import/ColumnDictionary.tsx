/**
 * The source editor of a table (B4–B6; mock-up screen 2): its variables grouped by section, each
 * with its label, type, allowed values, description flag, origin and uses; variables added,
 * renamed (the data's name kept as the alias), moved, duplicated, merged, split and deleted, with
 * what uses them shown first; sections added and renamed; and an editor for one variable: type and
 * formats, label, section, description, missing values and allowed values (B4, B5). The table's
 * time zone is edited here too.
 */
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Drawer,
  Group,
  Menu,
  Modal,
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
  type ProjectFile,
  type Source,
  isKnownTimeZone,
  objectKey,
} from "@cindermed/model";
import { Fragment, useState } from "react";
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
import {
  addColumn,
  addSection,
  deleteColumn,
  duplicateColumn,
  mergeColumns,
  moveColumn,
  nameIssue,
  renameColumn,
  renameSection,
  splitColumn,
  splitNames,
  countUses,
} from "./source-edit";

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
  readonly project: ProjectFile;
  readonly source: Source;
  readonly versions: ReadonlyMap<string, string>;
  readonly store: Pick<ProjectStore, "apply" | "newId">;
  readonly onLoaded: (loaded: Loaded) => void;
  readonly canEdit: boolean;
  readonly onBack: () => void;
}

/** Whether a column lacks its semantic description (B4 flags them). */
const undescribed = (column: Column) => (column.description ?? "").trim() === "";

/** The allowed values in a few words: `1 yes · 0 no`. */
const valuesSummary = (column: Column) =>
  (column.allowedValues ?? [])
    .map((v) => (v.label === undefined ? v.code : `${v.code} ${v.label}`))
    .join(" · ");

/** The action dialog open, if any. */
type Action =
  | { kind: "add" }
  | { kind: "section"; sectionId?: string }
  | { kind: "rename"; column: Column }
  | { kind: "move"; column: Column }
  | { kind: "merge"; column: Column; other: Column }
  | { kind: "split"; column: Column }
  | { kind: "delete"; column: Column };

export function ColumnDictionary({
  project,
  source,
  versions,
  store,
  onLoaded,
  canEdit,
  onBack,
}: ColumnDictionaryProps) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<Column>();
  const [action, setAction] = useState<Action>();
  const [zone, setZone] = useState(source.timeZone ?? "");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string }>();
  const missing = source.columns.filter(undescribed).length;
  const sections = source.sections ?? [];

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
  /** Runs an action's changes and closes its dialog when they are saved. */
  const run = async (changes: StoreChange[], done: string) => {
    if (await save(changes, done)) setAction(undefined);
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

  // Variables by section, in the table's order; those without a section last.
  const needle = search.trim().toLowerCase();
  const shown = source.columns.filter(
    (c) =>
      needle === "" ||
      c.name.toLowerCase().includes(needle) ||
      (c.label ?? "").toLowerCase().includes(needle),
  );
  const groups = [
    ...sections.map((s) => ({
      id: s.id,
      name: s.name,
      columns: shown.filter((c) => c.sectionId === s.id),
    })),
    {
      id: "",
      name: t("columns.noSection"),
      columns: shown.filter(
        (c) => c.sectionId === undefined || !sections.some((s) => s.id === c.sectionId),
      ),
    },
  ].filter((g) => g.columns.length > 0 || (g.id !== "" && needle === ""));
  const neighbours = (column: Column) => {
    const i = source.columns.findIndex((c) => c.id === column.id);
    return { above: source.columns[i - 1], below: source.columns[i + 1] };
  };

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
      <Group gap="xs">
        {canEdit && (
          <>
            <Button
              size="xs"
              onClick={() => {
                setAction({ kind: "add" });
              }}
            >
              {t("editor.addVariable")}
            </Button>
            <Button
              size="xs"
              variant="default"
              onClick={() => {
                setAction({ kind: "section" });
              }}
            >
              {t("editor.addSection")}
            </Button>
          </>
        )}
        <TextInput
          size="xs"
          placeholder={t("editor.search")}
          aria-label={t("editor.search")}
          value={search}
          onChange={(e) => {
            setSearch(e.currentTarget.value);
          }}
          w={260}
        />
      </Group>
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
            <Table.Th>{t("editor.allowedValues")}</Table.Th>
            <Table.Th>{t("columns.description")}</Table.Th>
            <Table.Th>{t("editor.origin")}</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {groups.map((group) => (
            <Fragment key={group.id}>
              <Table.Tr bg="var(--mantine-color-default-hover)">
                <Table.Td colSpan={7}>
                  <Group gap="xs">
                    <Text fw={600} size="sm">
                      {group.name}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {t("editor.variables", { count: group.columns.length })}
                    </Text>
                    {canEdit && group.id !== "" && (
                      <Button
                        size="compact-xs"
                        variant="subtle"
                        aria-label={t("editor.renameSectionOf", { name: group.name })}
                        onClick={() => {
                          setAction({ kind: "section", sectionId: group.id });
                        }}
                      >
                        {t("editor.renameSection")}
                      </Button>
                    )}
                  </Group>
                </Table.Td>
              </Table.Tr>
              {group.columns.map((c) => {
                const uses = countUses(project, c.id);
                const { above, below } = neighbours(c);
                return (
                  <Table.Tr key={c.id}>
                    <Table.Td ff="monospace">
                      {c.name}
                      {c.originalName !== undefined && (
                        <Text size="xs" c="dimmed" ff="monospace">
                          {t("editor.alias", { name: c.originalName })}
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>{c.label}</Table.Td>
                    <Table.Td>{t(`grid.dataType.${c.dataType}`)}</Table.Td>
                    <Table.Td>
                      <Text size="sm" lineClamp={1} maw={260}>
                        {valuesSummary(c) || "—"}
                      </Text>
                    </Table.Td>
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
                    <Table.Td>
                      <Badge
                        variant="light"
                        color={c.provenance?.kind === "user" ? "violet" : "gray"}
                      >
                        {c.provenance?.kind === "user" ? t("editor.byHand") : t("editor.imported")}
                      </Badge>
                      {uses > 0 && (
                        <Text size="xs" c="dimmed">
                          {t("editor.uses", { count: uses })}
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      <Group gap={4} wrap="nowrap">
                        <Button
                          size="xs"
                          variant="subtle"
                          aria-label={t(canEdit ? "columns.editOne" : "columns.viewOne", {
                            name: c.name,
                          })}
                          onClick={() => {
                            setNotice(undefined);
                            setEditing(c);
                          }}
                        >
                          {canEdit ? t("columns.edit") : t("columns.view")}
                        </Button>
                        {canEdit && (
                          /* The menu opens from a click on a visible row, so it never needs to
                              hide when its button leaves the screen; and in tests (jsdom, no layout)
                              floating-ui would take the button for hidden and hide the menu. */
                          <Menu position="bottom-end" withinPortal hideDetached={false}>
                            <Menu.Target>
                              <ActionIcon
                                variant="subtle"
                                aria-label={t("editor.actionsOf", { name: c.name })}
                              >
                                ⋯
                              </ActionIcon>
                            </Menu.Target>
                            <Menu.Dropdown>
                              <Menu.Item
                                onClick={() => {
                                  setAction({ kind: "rename", column: c });
                                }}
                              >
                                {t("editor.rename")}
                              </Menu.Item>
                              <Menu.Item
                                onClick={() => {
                                  setAction({ kind: "move", column: c });
                                }}
                              >
                                {t("editor.move")}
                              </Menu.Item>
                              <Menu.Item
                                disabled={above === undefined}
                                onClick={() => {
                                  if (above !== undefined)
                                    setAction({ kind: "merge", column: c, other: above });
                                }}
                              >
                                {t("editor.mergeAbove")}
                              </Menu.Item>
                              <Menu.Item
                                disabled={below === undefined}
                                onClick={() => {
                                  if (below !== undefined)
                                    setAction({ kind: "merge", column: c, other: below });
                                }}
                              >
                                {t("editor.mergeBelow")}
                              </Menu.Item>
                              <Menu.Item
                                onClick={() => {
                                  setAction({ kind: "split", column: c });
                                }}
                              >
                                {t("editor.split")}
                              </Menu.Item>
                              <Menu.Item
                                onClick={() => {
                                  void save(
                                    [duplicateColumn(source, c, store.newId("column"))],
                                    t("editor.duplicated", { name: c.name }),
                                  );
                                }}
                              >
                                {t("editor.duplicate")}
                              </Menu.Item>
                              <Menu.Divider />
                              <Menu.Item
                                color="red"
                                disabled={source.columns.length < 2}
                                onClick={() => {
                                  setAction({ kind: "delete", column: c });
                                }}
                              >
                                {uses > 0
                                  ? t("editor.deleteUsed", { count: uses })
                                  : t("editor.delete")}
                              </Menu.Item>
                            </Menu.Dropdown>
                          </Menu>
                        )}
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Fragment>
          ))}
        </Table.Tbody>
      </Table>
      <Modal
        opened={action !== undefined}
        onClose={() => {
          setAction(undefined);
        }}
        title={action === undefined ? "" : t(`editor.titles.${action.kind}`)}
      >
        {action !== undefined && (
          <ActionForm
            key={JSON.stringify([action.kind, "column" in action ? action.column.id : ""])}
            action={action}
            project={project}
            source={source}
            versions={versions}
            newId={(kind) => store.newId(kind)}
            onRun={run}
            onCancel={() => {
              setAction(undefined);
            }}
          />
        )}
      </Modal>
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

interface ActionFormProps {
  readonly action: Action;
  readonly project: ProjectFile;
  readonly source: Source;
  readonly versions: ReadonlyMap<string, string>;
  readonly newId: (kind: "column" | "section") => string;
  readonly onRun: (changes: StoreChange[], done: string) => Promise<void>;
  readonly onCancel: () => void;
}

/** The dialog of one source action: its fields, what it will change, and its button. */
function ActionForm({
  action,
  project,
  source,
  versions,
  newId,
  onRun,
  onCancel,
}: ActionFormProps) {
  const { t } = useTranslation();
  const column = "column" in action ? action.column : undefined;
  const section =
    action.kind === "section" ? source.sections?.find((s) => s.id === action.sectionId) : undefined;
  const [name, setName] = useState(
    action.kind === "rename"
      ? action.column.name
      : action.kind === "section"
        ? (section?.name ?? "")
        : "",
  );
  const [dataType, setDataType] = useState<ColumnType>("string");
  const [sectionId, setSectionId] = useState(column?.sectionId ?? "");
  const [keepFirst, setKeepFirst] = useState(true);
  const [names, setNames] = useState("");
  const [busy, setBusy] = useState(false);
  const uses = column === undefined ? 0 : countUses(project, column.id);
  const go = (changes: StoreChange[], done: string) => {
    setBusy(true);
    void onRun(changes, done).finally(() => {
      setBusy(false);
    });
  };
  const sectionOptions = [
    { value: "", label: t("columns.noSection") },
    ...(source.sections ?? []).map((s) => ({ value: s.id, label: s.name })),
  ];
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
  const nameError = (issue: string | undefined) =>
    issue === undefined ? undefined : t(`editor.issues.${issue}`);

  switch (action.kind) {
    case "add": {
      const issue = nameIssue(source, name);
      return (
        <Stack gap="sm">
          <TextInput
            label={t("columns.name")}
            value={name}
            error={name === "" ? undefined : nameError(issue)}
            onChange={(e) => {
              setName(e.currentTarget.value);
            }}
          />
          <NativeSelect
            label={t("columns.type")}
            value={dataType}
            data={TYPES.map((type) => ({ value: type, label: t(`grid.dataType.${type}`) }))}
            onChange={(e) => {
              setDataType(e.currentTarget.value as ColumnType);
            }}
          />
          <NativeSelect
            label={t("columns.section")}
            value={sectionId}
            data={sectionOptions}
            onChange={(e) => {
              setSectionId(e.currentTarget.value);
            }}
          />
          {buttons(t("editor.create"), issue !== undefined, () => {
            go(
              [addColumn(source, { name, dataType, sectionId }, newId("column"))],
              t("editor.added", { name }),
            );
          })}
        </Stack>
      );
    }
    case "section": {
      const trimmed = name.trim();
      const taken = (source.sections ?? []).some((s) => s.name === trimmed && s.id !== section?.id);
      return (
        <Stack gap="sm">
          <TextInput
            label={t("editor.sectionName")}
            value={name}
            error={taken ? t("editor.issues.sectionTaken") : undefined}
            onChange={(e) => {
              setName(e.currentTarget.value);
            }}
          />
          {buttons(t("columns.save"), trimmed === "" || taken, () => {
            go(
              [
                section === undefined
                  ? addSection(source, trimmed, newId("section"), versions)
                  : renameSection(source, section.id, trimmed, versions),
              ],
              t("editor.sectionSaved", { name: trimmed }),
            );
          })}
        </Stack>
      );
    }
    case "rename": {
      const issue =
        name === action.column.name ? "unchanged" : nameIssue(source, name, action.column.id);
      const keepsAlias =
        action.column.originalName ??
        (action.column.provenance?.kind === "user" ? undefined : action.column.name);
      return (
        <Stack gap="sm">
          <TextInput
            label={t("editor.newName")}
            value={name}
            error={issue === "unchanged" ? undefined : nameError(issue)}
            onChange={(e) => {
              setName(e.currentTarget.value);
            }}
          />
          {uses > 0 && <Alert color="blue" title={t("editor.renameUses", { count: uses })} />}
          {keepsAlias !== undefined && keepsAlias !== name && (
            <Alert color="yellow" title={t("editor.aliasNote", { name: keepsAlias })} />
          )}
          {buttons(t("editor.rename"), issue !== undefined, () => {
            go([renameColumn(action.column, name, versions)], t("editor.renamed", { name }));
          })}
        </Stack>
      );
    }
    case "move":
      return (
        <Stack gap="sm">
          <NativeSelect
            label={t("columns.section")}
            value={sectionId}
            data={sectionOptions}
            onChange={(e) => {
              setSectionId(e.currentTarget.value);
            }}
          />
          {buttons(t("editor.move"), sectionId === (action.column.sectionId ?? ""), () => {
            go(
              [moveColumn(action.column, sectionId, versions)],
              t("editor.moved", { name: action.column.name }),
            );
          })}
        </Stack>
      );
    case "merge": {
      const [keep, other] = keepFirst
        ? [action.column, action.other]
        : [action.other, action.column];
      const moved = countUses(project, other.id);
      return (
        <Stack gap="sm">
          <Text size="sm">{t("editor.mergeExplain")}</Text>
          <NativeSelect
            label={t("editor.keep")}
            value={keepFirst ? "first" : "second"}
            data={[
              { value: "first", label: action.column.name },
              { value: "second", label: action.other.name },
            ]}
            onChange={(e) => {
              setKeepFirst(e.currentTarget.value === "first");
            }}
          />
          <Alert
            color="yellow"
            title={t("editor.mergeEffect", { keep: keep.name, other: other.name, count: moved })}
          />
          {buttons(t("editor.merge"), false, () => {
            go(
              mergeColumns(project, keep, other, versions),
              t("editor.merged", { keep: keep.name, other: other.name }),
            );
          })}
        </Stack>
      );
    }
    case "split": {
      const list = splitNames(names);
      const repeated = new Set(list).size < list.length;
      const issues = list.map((n) => nameIssue(source, n)).filter((i) => i !== undefined);
      const blocked = list.length === 0 || repeated || issues.length > 0;
      return (
        <Stack gap="sm">
          <Text size="sm">{t("editor.splitExplain", { name: action.column.name })}</Text>
          <Textarea
            label={t("editor.splitNames")}
            description={t("editor.splitHint")}
            rows={4}
            value={names}
            error={
              repeated
                ? t("editor.issues.namesRepeated")
                : issues[0] === undefined
                  ? undefined
                  : nameError(issues[0])
            }
            onChange={(e) => {
              setNames(e.currentTarget.value);
            }}
          />
          {buttons(t("editor.split"), blocked, () => {
            go(
              splitColumn(source, action.column, list, () => newId("column")),
              t("editor.splitDone", { name: action.column.name, count: list.length }),
            );
          })}
        </Stack>
      );
    }
    case "delete":
      return (
        <Stack gap="sm">
          <Text size="sm">{t("editor.deleteConfirm", { name: action.column.name })}</Text>
          {uses > 0 && <Alert color="red" title={t("editor.deleteUses", { count: uses })} />}
          {buttons(
            t("editor.delete"),
            false,
            () => {
              go(
                [deleteColumn(action.column, versions)],
                t("editor.deleted", { name: action.column.name }),
              );
            },
            true,
          )}
        </Stack>
      );
  }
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
