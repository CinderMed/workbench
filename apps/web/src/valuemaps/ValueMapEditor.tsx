/**
 * The value map editor (E1, #44): the map's name, target and description, then its entries, one
 * line each (the source value and its label, the action, the code). The entries are virtualized,
 * so a map of a few thousand codes stays quick; a filter finds an entry, or the ones to fix.
 * Above them, the rows that use the map and the allowed values of their columns still without an
 * entry, which one button adds, or marks absent (E1b). The elements an entry sets (E6) open in a
 * dialog of their own; entries can be imported from a file (E1b).
 */
import {
  ActionIcon,
  Alert,
  Box,
  Button,
  Checkbox,
  Group,
  Modal,
  NativeSelect,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import type { Column, ProjectFile, ValueMap } from "@cindermed/model";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { StoreChange } from "../storage/project-store";
import { FixedValueList } from "../values/FixedValueList";
import { type CodeSearch, CodeSearchPanel } from "./CodeSearchPanel";
import { ImportEntriesDialog } from "./ImportEntriesDialog";
import {
  type EntryAction,
  type EntryDraft,
  type CodeCheck,
  type EntryIssue,
  VALUE_MAP_TARGETS,
  type ValueMapDraft,
  type ValueMapTarget,
  actionsFor,
  codeCheck,
  createValueMap,
  freeValueMapName,
  newEntryDraft,
  newValueMapDraft,
  setIssues,
  setSummary,
  setsElements,
  takesCoding,
  uncoveredValues,
  unknownValues,
  updateValueMap,
  valueMapCheck,
  valueMapDraft,
  valueMapOf,
  valueMapUses,
  withAbsent,
  withValues,
} from "./value-map-edit";

/** The height of one entry line, with the room for its issue under it. */
const ENTRY_HEIGHT = 64;
const LIST_HEIGHT = 384;

export interface ValueMapEditorProps {
  readonly project: ProjectFile;
  readonly versions: ReadonlyMap<string, string>;
  /** The map to edit; without it, a new map. */
  readonly valueMap?: ValueMap;
  /** For a new map: the column whose allowed values propose its entries, and its target. */
  readonly column?: Column;
  readonly target?: ValueMapTarget;
  readonly newId: () => string;
  /** Saves the changes: undefined when saved, else why not. */
  readonly onSave: (changes: StoreChange[]) => Promise<string | undefined>;
  readonly onClose: () => void;
  /** The code search (E2): only in the signed-in app, when the server has a terminology service. */
  readonly codeSearch?: CodeSearch | undefined;
}

/** The columns whose allowed values can propose the entries of a new map. */
const proposingColumns = (project: ProjectFile) =>
  project.sources.flatMap((s) =>
    s.columns
      .filter((c) => c.allowedValues !== undefined && c.allowedValues.length > 0)
      .map((c) => ({ value: c.id, label: `${s.name}.${c.name}`, column: c })),
  );

export function ValueMapEditor({
  project,
  versions,
  valueMap,
  column,
  target,
  newId,
  onSave,
  onClose,
  codeSearch,
}: ValueMapEditorProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<ValueMapDraft>(() =>
    valueMap !== undefined
      ? valueMapDraft(valueMap)
      : column !== undefined
        ? newValueMapDraft(
            freeValueMapName(project, column.name),
            target ?? "CodeableConcept",
            "",
            column,
          )
        : newValueMapDraft("", target ?? "CodeableConcept", ""),
  );
  const [fromColumn, setFromColumn] = useState(
    column?.allowedValues !== undefined && column.allowedValues.length > 0 ? column.id : "",
  );
  const [filter, setFilter] = useState("");
  const [onlyToFix, setOnlyToFix] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const counter = useRef(0);
  const newKey = () => `n${String(counter.current++)}`;

  const uses = useMemo(
    () => (valueMap === undefined ? [] : valueMapUses(project, valueMap.id)),
    [project, valueMap],
  );
  const check = valueMapCheck(project, draft, valueMap?.id);
  const unknown = unknownValues(uses, draft);
  const uncovered = uncoveredValues(uses, draft);
  const columns = valueMap === undefined ? proposingColumns(project) : [];

  const shown = useMemo(() => {
    const words = filter.trim().toLowerCase();
    return draft.entries.flatMap((entry, i) => {
      if (onlyToFix && check.entries[i] === undefined && unknown[i] !== true) return [];
      const text = [entry.sourceValue, entry.sourceLabel, entry.code, entry.display, entry.value]
        .join(" ")
        .toLowerCase();
      return words === "" || text.includes(words) ? [i] : [];
    });
  }, [draft.entries, filter, onlyToFix, check.entries, unknown]);

  /** The import of entries from a file (E1b). */
  const [importing, setImporting] = useState(false);
  /** The entry whose elements are edited (E6), by position. */
  const [setting, setSetting] = useState<number>();
  const settingEntry = setting === undefined ? undefined : draft.entries[setting];
  /** The entry a code found by the search goes to (E2), by key: it survives removals. */
  const [selected, setSelected] = useState<string>();
  const selectedAt = draft.entries.findIndex((e) => e.key === selected);
  /** Bumped when an entry is added: the list shows its end. */
  const [end, setEnd] = useState(0);

  const setEntry = (i: number, change: Partial<EntryDraft>) => {
    setDraft({
      ...draft,
      entries: draft.entries.map((e, j) => (j === i ? { ...e, ...change } : e)),
    });
  };
  const removeEntry = (i: number) => {
    setDraft({ ...draft, entries: draft.entries.filter((_, j) => j !== i) });
  };
  const addEntry = () => {
    setFilter("");
    setOnlyToFix(false);
    setDraft({ ...draft, entries: [...draft.entries, newEntryDraft(newKey())] });
    setEnd((n) => n + 1);
  };
  const proposeFrom = (columnId: string) => {
    setFromColumn(columnId);
    const column = columns.find((c) => c.value === columnId)?.column;
    setDraft(newValueMapDraft(draft.name, draft.target, draft.description, column));
  };

  const submit = async () => {
    const [first] = check.issues;
    if (first !== undefined) {
      setError(t(`valueMaps.issues.${first}`));
      return;
    }
    setSaving(true);
    const saved = valueMapOf(draft, valueMap?.id ?? newId(), valueMap);
    const failed = await onSave([
      valueMap === undefined ? createValueMap(saved) : updateValueMap(saved, versions),
    ]);
    setSaving(false);
    setError(failed);
  };

  return (
    <Modal
      opened
      onClose={onClose}
      size="90%"
      title={
        valueMap === undefined
          ? t("valueMaps.editor.newTitle")
          : t("valueMaps.editor.title", { name: valueMap.name })
      }
    >
      <Stack gap="sm">
        <Group grow align="flex-start">
          <TextInput
            label={t("valueMaps.name")}
            description={t("valueMaps.nameHint")}
            withAsterisk
            value={draft.name}
            error={
              check.issues.includes("nameInvalid") && draft.name !== ""
                ? t("valueMaps.issues.nameInvalid")
                : check.issues.includes("nameTaken")
                  ? t("valueMaps.issues.nameTaken")
                  : undefined
            }
            onChange={(e) => {
              setDraft({ ...draft, name: e.currentTarget.value });
            }}
          />
          <NativeSelect
            label={t("valueMaps.target")}
            description={t("valueMaps.targetHint")}
            value={draft.target}
            data={VALUE_MAP_TARGETS.map((target) => ({
              value: target,
              label: t(`valueMaps.targets.${target}`),
            }))}
            onChange={(e) => {
              setDraft({ ...draft, target: e.currentTarget.value as ValueMapTarget });
            }}
          />
          {valueMap === undefined && (
            <NativeSelect
              label={t("valueMaps.editor.fromColumn")}
              description={t("valueMaps.editor.fromColumnHint")}
              value={fromColumn}
              data={[
                { value: "", label: t("valueMaps.editor.noColumn") },
                ...columns.map(({ value, label }) => ({ value, label })),
              ]}
              onChange={(e) => {
                proposeFrom(e.currentTarget.value);
              }}
            />
          )}
        </Group>
        <TextInput
          label={t("valueMaps.description")}
          value={draft.description}
          onChange={(e) => {
            setDraft({ ...draft, description: e.currentTarget.value });
          }}
        />
        {valueMap !== undefined && (
          <Text size="sm" c="dimmed">
            {uses.length === 0
              ? t("valueMaps.notUsed")
              : t("valueMaps.editor.usedBy", {
                  rows: uses
                    .map((u) =>
                      u.column === undefined ? u.row.code : `${u.row.code} (${u.column.name})`,
                    )
                    .join(", "),
                })}
          </Text>
        )}
        {uses.length > 1 && (
          <Alert color="blue" py={6} title={t("valueMaps.editor.shared", { count: uses.length })} />
        )}
        {uncovered.length > 0 && (
          <Alert
            color="yellow"
            title={t("valueMaps.editor.uncovered", { count: uncovered.length })}
          >
            <Group justify="space-between" wrap="nowrap">
              <Text size="sm" lineClamp={2}>
                {uncovered.map((v) => v.code).join(", ")}
              </Text>
              <Button
                size="xs"
                variant="light"
                onClick={() => {
                  setDraft(withValues(draft, uncovered, newKey));
                }}
              >
                {t("valueMaps.editor.addUncovered")}
              </Button>
              <Button
                size="xs"
                variant="light"
                color="gray"
                onClick={() => {
                  setDraft(withAbsent(draft, uncovered, newKey));
                }}
              >
                {t("valueMaps.editor.markAbsent")}
              </Button>
            </Group>
          </Alert>
        )}
        <Group justify="space-between">
          <Group gap="sm">
            <TextInput
              aria-label={t("valueMaps.editor.filter")}
              placeholder={t("valueMaps.editor.filter")}
              size="xs"
              value={filter}
              onChange={(e) => {
                setFilter(e.currentTarget.value);
              }}
            />
            <Checkbox
              size="xs"
              label={t("valueMaps.editor.onlyToFix")}
              checked={onlyToFix}
              onChange={(e) => {
                setOnlyToFix(e.currentTarget.checked);
              }}
            />
          </Group>
          <Text size="xs" c="dimmed">
            {t("valueMaps.editor.shown", { shown: shown.length, count: draft.entries.length })}
          </Text>
        </Group>
        <Group align="flex-start" wrap="nowrap" gap="md">
          <Box style={{ flex: 1, minWidth: 0 }}>
            <EntryList
              draft={draft}
              shown={shown}
              issues={check.entries}
              unknown={unknown}
              end={end}
              selected={selected}
              onSelect={setSelected}
              onEntry={setEntry}
              onRemove={removeEntry}
              onSets={setSetting}
            />
          </Box>
          {codeSearch !== undefined && takesCoding(draft.target) && (
            <CodeSearchPanel
              codeSearch={codeSearch}
              entry={selectedAt < 0 ? undefined : selectedAt + 1}
              onAssign={(found) => {
                if (selectedAt < 0) return;
                // A code chosen in the search is not typed by hand: it is verified, not "manual".
                setEntry(selectedAt, {
                  action: "use",
                  system: found.system,
                  code: found.code,
                  display: found.display ?? "",
                  untyped: true,
                });
              }}
            />
          )}
        </Group>
        {importing && (
          <ImportEntriesDialog
            project={project}
            draft={draft}
            onImport={(next) => {
              setDraft(next);
              setFilter("");
              setOnlyToFix(false);
              setImporting(false);
            }}
            onClose={() => {
              setImporting(false);
            }}
          />
        )}
        {settingEntry !== undefined && setting !== undefined && (
          <Modal
            opened
            onClose={() => {
              setSetting(undefined);
            }}
            title={t(
              settingEntry.action === "setElement"
                ? "valueMaps.sets.titleSet"
                : "valueMaps.sets.titleAlso",
              { value: settingEntry.sourceValue.trim() },
            )}
            size="lg"
          >
            <Stack gap="sm">
              <Text size="sm" c="dimmed">
                {t("valueMaps.sets.hint")}
              </Text>
              <FixedValueList
                fixed={settingEntry.set}
                issues={setIssues(settingEntry.set)}
                prefix="valueMaps.sets"
                onFixed={(set) => {
                  setEntry(setting, { set });
                }}
              />
              <Group justify="flex-end">
                <Button
                  onClick={() => {
                    setSetting(undefined);
                  }}
                >
                  {t("valueMaps.sets.done")}
                </Button>
              </Group>
            </Stack>
          </Modal>
        )}
        <Group justify="space-between">
          <Group gap="xs">
            <Button size="xs" variant="subtle" onClick={addEntry}>
              {t("valueMaps.editor.addEntry")}
            </Button>
            <Button
              size="xs"
              variant="subtle"
              onClick={() => {
                setImporting(true);
              }}
            >
              {t("valueMaps.editor.importEntries")}
            </Button>
          </Group>
          <Group gap="xs">
            {error !== undefined && (
              <Text size="sm" c="red" role="alert">
                {error}
              </Text>
            )}
            <Button variant="default" onClick={onClose}>
              {t("columns.cancel")}
            </Button>
            <Button loading={saving} onClick={() => void submit()}>
              {t("valueMaps.save")}
            </Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

interface EntryListProps {
  readonly draft: ValueMapDraft;
  /** The positions of the entries the filter shows. */
  readonly shown: readonly number[];
  readonly issues: readonly (EntryIssue | undefined)[];
  readonly unknown: readonly boolean[];
  /** Changes when an entry is added at the end, to show it. */
  readonly end: number;
  /** The key of the selected entry, which the code search assigns to. */
  readonly selected?: string | undefined;
  readonly onSelect?: (key: string) => void;
  readonly onEntry: (i: number, change: Partial<EntryDraft>) => void;
  readonly onRemove: (i: number) => void;
  /** Opens the elements the entry sets. */
  readonly onSets: (i: number) => void;
}

/**
 * The entries, virtualized. A component of its own inside the dialog: the dialog's content mounts
 * after the editor, and the virtualizer needs its scroll element when it mounts.
 */
function EntryList({
  draft,
  shown,
  issues,
  unknown,
  end,
  selected,
  onSelect,
  onEntry,
  onRemove,
  onSets,
}: EntryListProps) {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  // React Compiler cannot memoize TanStack Virtual's API and skips this component, as the grid:
  // the virtual entries must follow every scroll.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: shown.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ENTRY_HEIGHT,
    getItemKey: (index) => draft.entries[shown[index] ?? -1]?.key ?? index,
    overscan: 6,
  });
  useEffect(() => {
    if (end > 0) virtualizer.scrollToIndex(shown.length - 1, { align: "end" });
    // Only an added entry scrolls the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end]);
  const coding = takesCoding(draft.target);
  const actionLabel = (action: EntryAction) => t(`valueMaps.actions.${action}`);

  return (
    <Box
      ref={scrollRef}
      role="list"
      aria-label={t("valueMaps.editor.entries")}
      style={{ height: LIST_HEIGHT, overflowY: "auto" }}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
        {virtualizer.getVirtualItems().map((item) => {
          const i = shown[item.index];
          const entry = i === undefined ? undefined : draft.entries[i];
          if (i === undefined || entry === undefined) return null;
          const n = String(i + 1);
          const issue = issues[i];
          const actions = actionsFor(draft.target, entry.action);
          return (
            <Box
              key={item.key}
              role="listitem"
              aria-label={t("valueMaps.editor.entry", { n })}
              aria-current={entry.key === selected ? true : undefined}
              onFocusCapture={() => onSelect?.(entry.key)}
              style={{
                background:
                  entry.key === selected ? "var(--mantine-primary-color-light)" : undefined,
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: ENTRY_HEIGHT,
                transform: `translateY(${String(item.start)}px)`,
              }}
            >
              <Group gap="xs" wrap="nowrap" align="center">
                <TextInput
                  size="xs"
                  aria-label={t("valueMaps.editor.sourceValue", { n })}
                  placeholder={t("valueMaps.editor.sourceValuePlaceholder")}
                  style={{ flex: 1 }}
                  value={entry.sourceValue}
                  onChange={(e) => {
                    onEntry(i, { sourceValue: e.currentTarget.value });
                  }}
                />
                <TextInput
                  size="xs"
                  aria-label={t("valueMaps.editor.sourceLabel", { n })}
                  placeholder={t("valueMaps.editor.sourceLabelPlaceholder")}
                  style={{ flex: 1.5 }}
                  value={entry.sourceLabel}
                  onChange={(e) => {
                    onEntry(i, { sourceLabel: e.currentTarget.value });
                  }}
                />
                <NativeSelect
                  size="xs"
                  aria-label={t("valueMaps.editor.action", { n })}
                  style={{ flex: 1 }}
                  value={entry.action}
                  data={actions.map((a) => ({ value: a, label: actionLabel(a) }))}
                  onChange={(e) => {
                    onEntry(i, { action: e.currentTarget.value as EntryAction });
                  }}
                />
                {entry.action === "setElement" ? (
                  <Group gap="xs" wrap="nowrap" style={{ flex: coding ? 4.5 : 1.5, minWidth: 0 }}>
                    <Button
                      size="compact-xs"
                      variant="light"
                      aria-label={t("valueMaps.editor.setOf", { n })}
                      onClick={() => {
                        onSets(i);
                      }}
                    >
                      {t("valueMaps.editor.set", { count: entry.set.length })}
                    </Button>
                    <Text size="xs" c="dimmed" truncate ff="monospace">
                      {setSummary(entry.set)}
                    </Text>
                  </Group>
                ) : entry.action !== "use" ? (
                  <Text size="xs" c="dimmed" style={{ flex: coding ? 4.5 : 1.5 }}>
                    {t(`valueMaps.actionHints.${entry.action}`)}
                  </Text>
                ) : coding ? (
                  <>
                    <TextInput
                      size="xs"
                      aria-label={t("valueMaps.editor.system", { n })}
                      placeholder={t("valueMaps.editor.systemPlaceholder")}
                      style={{ flex: 2 }}
                      value={entry.system}
                      onChange={(e) => {
                        onEntry(i, { system: e.currentTarget.value, untyped: false });
                      }}
                    />
                    <TextInput
                      size="xs"
                      aria-label={t("valueMaps.editor.code", { n })}
                      placeholder={t("valueMaps.editor.codePlaceholder")}
                      style={{ flex: 1 }}
                      value={entry.code}
                      onChange={(e) => {
                        onEntry(i, { code: e.currentTarget.value, untyped: false });
                      }}
                    />
                    <TextInput
                      size="xs"
                      aria-label={t("valueMaps.editor.display", { n })}
                      placeholder={t("valueMaps.editor.displayPlaceholder")}
                      style={{ flex: 1.5 }}
                      value={entry.display}
                      onChange={(e) => {
                        onEntry(i, { display: e.currentTarget.value, untyped: false });
                      }}
                    />
                    <CodeCheckMark check={codeCheck(entry)} n={n} />
                  </>
                ) : draft.target === "boolean" ? (
                  <NativeSelect
                    size="xs"
                    aria-label={t("valueMaps.editor.value", { n })}
                    style={{ flex: 1.5 }}
                    value={entry.value}
                    data={[
                      { value: "", label: t("transforms.choose") },
                      { value: "true", label: "true" },
                      { value: "false", label: "false" },
                    ]}
                    onChange={(e) => {
                      onEntry(i, { value: e.currentTarget.value });
                    }}
                  />
                ) : (
                  <TextInput
                    size="xs"
                    aria-label={t("valueMaps.editor.value", { n })}
                    placeholder={t("valueMaps.editor.valuePlaceholder")}
                    style={{ flex: 1.5 }}
                    value={entry.value}
                    onChange={(e) => {
                      onEntry(i, { value: e.currentTarget.value });
                    }}
                  />
                )}
                {entry.action === "use" && (setsElements(draft.target) || entry.set.length > 0) && (
                  <Button
                    size="compact-xs"
                    variant={entry.set.length === 0 ? "subtle" : "light"}
                    aria-label={t("valueMaps.editor.alsoOf", { n })}
                    title={setSummary(entry.set)}
                    onClick={() => {
                      onSets(i);
                    }}
                  >
                    {t("valueMaps.editor.also", { count: entry.set.length })}
                  </Button>
                )}
                <ActionIcon
                  variant="subtle"
                  color="red"
                  aria-label={t("valueMaps.editor.removeEntry", { n })}
                  onClick={() => {
                    onRemove(i);
                  }}
                >
                  ×
                </ActionIcon>
              </Group>
              {issue !== undefined ? (
                <Text size="xs" c="red">
                  {t(`valueMaps.issues.${issue}`)}
                </Text>
              ) : unknown[i] === true ? (
                <Text size="xs" c="orange">
                  {t("valueMaps.editor.unknownValue")}
                </Text>
              ) : null}
            </Box>
          );
        })}
      </div>
    </Box>
  );
}

const CHECK_MARKS: Record<CodeCheck["status"], { mark: string; color: string }> = {
  verified: { mark: "✓", color: "teal" },
  displayMismatch: { mark: "≠", color: "orange" },
  notFound: { mark: "✕", color: "red" },
  manual: { mark: "✎", color: "dimmed" },
  unchecked: { mark: "?", color: "dimmed" },
};

/** What the terminology server said of the entry's saved code (E4), as a mark with its words. */
function CodeCheckMark({ check, n }: { check: CodeCheck | undefined; n: string }) {
  const { t } = useTranslation();
  const label =
    check === undefined
      ? undefined
      : check.status === "displayMismatch" && check.serverDisplay !== undefined
        ? t("valueMaps.check.displayMismatchWith", { n, display: check.serverDisplay })
        : t(`valueMaps.check.${check.status}`, { n });
  const { mark, color } = CHECK_MARKS[check?.status ?? "unchecked"];
  return (
    <Text
      size="sm"
      c={color}
      w={16}
      ta="center"
      role={check === undefined ? undefined : "img"}
      aria-label={label}
      title={label}
      style={{ visibility: check === undefined ? "hidden" : "visible" }}
    >
      {mark}
    </Text>
  );
}
