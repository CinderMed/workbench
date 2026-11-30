/**
 * The code-table step of the import wizard (B3, #111): which columns of the file hold the codes,
 * labels and code system, which column of the project gets them as allowed values, and whether to
 * create a draft value map. The codes are listed in a virtualized list, so a table of thousands
 * stays usable.
 */
import {
  Alert,
  Badge,
  Checkbox,
  Group,
  NativeSelect,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import type { Column, ProjectFile } from "@cindermed/model";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  type CodeChanges,
  type CodeChoices,
  type CodeColumns,
  type CodeIssue,
  type ReadCodeTable,
  proposedValueMapName as proposedName,
} from "./code-table";
import type { DictionaryColumn } from "./dictionary";

const ROW_HEIGHT = 28;

export interface CodeTableStepProps {
  readonly project: ProjectFile;
  readonly fileColumns: readonly DictionaryColumn[];
  readonly columns: CodeColumns;
  readonly onColumns: (columns: CodeColumns) => void;
  readonly choices: CodeChoices;
  readonly onChoices: (change: Partial<CodeChoices>) => void;
  readonly read: ReadCodeTable;
  readonly target: Column | undefined;
  readonly changes: CodeChanges | undefined;
  readonly issues: readonly CodeIssue[];
}

export function CodeTableStep({
  project,
  fileColumns,
  columns,
  onColumns,
  choices,
  onChoices,
  read,
  target,
  changes,
  issues,
}: CodeTableStepProps) {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: read.entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });
  const fileOptions = fileColumns.map((c) => ({
    value: String(c.index),
    label: `${c.letter} · ${c.header}`,
  }));
  const pick = (label: string, key: keyof CodeColumns, optional: boolean) => (
    <NativeSelect
      label={label}
      value={columns[key] === undefined ? "" : String(columns[key])}
      data={[
        {
          value: "",
          label: optional ? t("import.codes.none") : t("import.codes.choose"),
          disabled: !optional,
        },
        ...fileOptions,
      ]}
      onChange={(e) => {
        const value = e.currentTarget.value;
        const next: Record<string, number> = {};
        for (const k of ["code", "label", "system"] as const) {
          const v = k === key ? (value === "" ? undefined : Number(value)) : columns[k];
          if (v !== undefined) next[k] = v;
        }
        onColumns(next);
      }}
    />
  );
  const source = project.sources.find((s) => s.id === choices.sourceId);
  const issueText = (issue: CodeIssue) =>
    t(`import.codes.issues.${issue.code}`, {
      count: "count" in issue ? issue.count : 0,
      type: "from" in issue ? t(`grid.dataType.${issue.from}`) : "",
      name: target?.name ?? "",
    });

  return (
    <Stack gap="sm">
      <Group align="flex-end" gap="sm">
        {pick(t("import.codes.codeColumn"), "code", false)}
        {pick(t("import.codes.labelColumn"), "label", true)}
        {pick(t("import.codes.systemColumn"), "system", true)}
      </Group>
      <Group align="flex-end" gap="sm">
        <NativeSelect
          label={t("import.codes.table")}
          value={choices.sourceId}
          data={[
            { value: "", label: t("import.codes.choose"), disabled: true },
            ...project.sources.map((s) => ({ value: s.id, label: s.name })),
          ]}
          onChange={(e) => {
            onChoices({ sourceId: e.currentTarget.value, columnId: "" });
          }}
        />
        <NativeSelect
          label={t("import.codes.column")}
          value={choices.columnId}
          data={[
            { value: "", label: t("import.codes.choose"), disabled: true },
            ...(source?.columns ?? []).map((c) => ({ value: c.id, label: c.name })),
          ]}
          onChange={(e) => {
            const columnId = e.currentTarget.value;
            const column = source?.columns.find((c) => c.id === columnId);
            onChoices({
              columnId,
              ...(column === undefined ? {} : { valueMapName: proposedName(column.name) }),
            });
          }}
        />
        {(target?.allowedValues?.length ?? 0) > 0 && (
          <Stack gap={4}>
            <Text size="sm" fw={500}>
              {t("import.codes.mode")}
            </Text>
            <SegmentedControl
              value={choices.mode}
              onChange={(value) => {
                onChoices({ mode: value === "replace" ? "replace" : "merge" });
              }}
              data={[
                { value: "merge", label: t("import.codes.merge") },
                { value: "replace", label: t("import.codes.replace") },
              ]}
            />
          </Stack>
        )}
      </Group>
      <Checkbox
        label={t("import.codes.valueMap")}
        checked={choices.valueMap}
        onChange={(e) => {
          onChoices({ valueMap: e.currentTarget.checked });
        }}
      />
      {choices.valueMap && (
        <Group align="flex-end" gap="sm">
          <TextInput
            label={t("import.codes.valueMapName")}
            value={choices.valueMapName}
            onChange={(e) => {
              onChoices({ valueMapName: e.currentTarget.value });
            }}
          />
          <NativeSelect
            label={t("import.codes.valueMapTarget")}
            value={choices.valueMapTarget}
            data={["CodeableConcept", "Coding"]}
            onChange={(e) => {
              onChoices({
                valueMapTarget: e.currentTarget.value === "Coding" ? "Coding" : "CodeableConcept",
              });
            }}
          />
          {columns.system === undefined && (
            <TextInput
              label={t("import.codes.system")}
              placeholder="http://loinc.org"
              value={choices.system}
              onChange={(e) => {
                onChoices({ system: e.currentTarget.value });
              }}
              style={{ flex: 1 }}
            />
          )}
        </Group>
      )}
      <Group gap="xs">
        <Badge color="green" variant="light">
          {t("import.codes.count", { count: read.entries.length })}
        </Badge>
        {changes !== undefined && (
          <Text size="sm" c="dimmed">
            {t("import.codes.changes", { ...changes })}
          </Text>
        )}
      </Group>
      {issues.map((issue) => (
        <Alert
          key={issue.code}
          color={issue.severity === "error" ? "red" : "yellow"}
          title={issueText(issue)}
          py={6}
        />
      ))}
      <div
        ref={scrollRef}
        role="list"
        aria-label={t("import.codes.list")}
        style={{
          height: 260,
          overflow: "auto",
          border: "1px solid var(--mantine-color-default-border)",
        }}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          {virtualizer.getVirtualItems().map((item) => {
            const entry = read.entries[item.index];
            if (entry === undefined) return null;
            return (
              <Group
                key={entry.code}
                role="listitem"
                gap="md"
                px="xs"
                wrap="nowrap"
                style={{
                  position: "absolute",
                  top: item.start,
                  height: ROW_HEIGHT,
                  left: 0,
                  right: 0,
                }}
              >
                <Text size="sm" ff="monospace" w={120}>
                  {entry.code}
                </Text>
                <Text size="sm" style={{ flex: 1 }} truncate>
                  {entry.label}
                </Text>
                {entry.system !== "" && (
                  <Text size="xs" c="dimmed" truncate>
                    {entry.system}
                  </Text>
                )}
              </Group>
            );
          })}
        </div>
      </div>
    </Stack>
  );
}
