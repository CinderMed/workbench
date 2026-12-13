/**
 * The import of value map entries from a file (E1b, #112): the file (CSV, TSV or an Excel
 * sheet), which column holds each part of an entry, merge or replace, then what the import does
 * and what stops it, with the first entries as a preview. The entries go into the map being
 * edited; the map is saved with them only when it is saved.
 */
import {
  Alert,
  Button,
  FileInput,
  Group,
  Modal,
  NativeSelect,
  SegmentedControl,
  Stack,
  Table,
  Text,
  TextInput,
} from "@mantine/core";
import type { ProjectFile } from "@cindermed/model";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  MAX_TEXT_BYTES,
  detectDelimiter,
  detectEncoding,
  readDelimited,
} from "../import/text-file";
import { type Workbook, openWorkbook } from "../import/xlsx";
import {
  ENTRY_PARTS,
  type EntryColumns,
  type EntryPart,
  type ImportMode,
  mergeEntries,
  proposeEntryColumns,
  readEntries,
} from "./entry-import";
import { type ValueMapDraft, takesCoding } from "./value-map-edit";

/** Issues and entries listed at most. */
const LISTED = 5;

type Opened =
  | { readonly kind: "rows"; readonly name: string; readonly rows: string[][] }
  | { readonly kind: "xlsx"; readonly name: string; readonly workbook: Workbook };

export interface ImportEntriesDialogProps {
  readonly project: ProjectFile;
  readonly draft: ValueMapDraft;
  readonly onImport: (draft: ValueMapDraft) => void;
  readonly onClose: () => void;
}

export function ImportEntriesDialog({
  project,
  draft,
  onImport,
  onClose,
}: ImportEntriesDialogProps) {
  const { t } = useTranslation();
  const [file, setFile] = useState<File | null>(null);
  const [opened, setOpened] = useState<Opened>();
  const [sheet, setSheet] = useState("");
  const [fileError, setFileError] = useState<string>();
  const [columns, setColumns] = useState<EntryColumns>({});
  const [fixedSystem, setFixedSystem] = useState("");
  const [mode, setMode] = useState<ImportMode>("merge");
  const coding = takesCoding(draft.target);

  const rows = useMemo(() => {
    if (opened === undefined) return [];
    return opened.kind === "rows" ? opened.rows : opened.workbook.readSheet(sheet);
  }, [opened, sheet]);
  const headers = rows[0] ?? [];

  const choose = async (chosen: File | null) => {
    setFile(chosen);
    setOpened(undefined);
    setFileError(undefined);
    if (chosen === null) return;
    try {
      const bytes = new Uint8Array(await chosen.arrayBuffer());
      let read: string[][];
      if (/\.xlsx$/i.test(chosen.name)) {
        const workbook = openWorkbook(bytes);
        const first = workbook.sheets[0];
        if (first === undefined) throw new Error(t("import.noSheets"));
        setOpened({ kind: "xlsx", name: chosen.name, workbook });
        setSheet(first);
        read = workbook.readSheet(first);
      } else {
        if (bytes.byteLength > MAX_TEXT_BYTES) throw new Error(t("import.tooLarge"));
        const encoding = detectEncoding(bytes);
        const sample = new TextDecoder(encoding === "utf-8-bom" ? "utf-8" : encoding).decode(
          bytes.subarray(0, 64 * 1024),
        );
        read = readDelimited(bytes, { encoding, delimiter: detectDelimiter(sample, chosen.name) });
        setOpened({ kind: "rows", name: chosen.name, rows: read });
      }
      setColumns(proposeEntryColumns(read[0] ?? []));
    } catch (error) {
      setFileError(error instanceof Error ? error.message : String(error));
    }
  };

  const read = useMemo(
    () =>
      rows.length === 0
        ? undefined
        : readEntries(project, rows, columns, fixedSystem, draft.target),
    [project, rows, columns, fixedSystem, draft.target],
  );
  const merged = useMemo(
    () =>
      read === undefined
        ? undefined
        : mergeEntries(
            draft,
            read.entries.map((e) => e.draft),
            mode,
          ),
    [draft, read, mode],
  );
  const needs: string[] = [];
  if (columns.sourceValue === undefined) needs.push(t("valueMaps.import.needsSourceValue"));
  if (columns.code === undefined && columns.action === undefined)
    needs.push(t("valueMaps.import.needsCode"));
  const blocked =
    read === undefined ||
    needs.length > 0 ||
    read.issues.length > 0 ||
    read.conflicts.length > 0 ||
    read.entries.length === 0;

  const parts = ENTRY_PARTS.filter((p) => coding || (p !== "system" && p !== "display"));
  const setColumn = (part: EntryPart, value: string) => {
    const others = Object.entries(columns).filter(([key]) => key !== part);
    setColumns(Object.fromEntries(value === "" ? others : [...others, [part, Number(value)]]));
  };

  return (
    <Modal opened onClose={onClose} title={t("valueMaps.import.title")} size="xl">
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {t("valueMaps.import.hint")}
        </Text>
        <FileInput
          label={t("valueMaps.import.file")}
          accept=".csv,.tsv,.txt,.xlsx"
          value={file}
          onChange={(chosen) => void choose(chosen)}
          error={fileError}
        />
        {opened?.kind === "xlsx" && (
          <NativeSelect
            label={t("import.sheet")}
            value={sheet}
            data={[...opened.workbook.sheets]}
            onChange={(e) => {
              setSheet(e.currentTarget.value);
            }}
          />
        )}
        {opened !== undefined && (
          <>
            <Group grow align="flex-start">
              {parts.map((part) => (
                <NativeSelect
                  key={part}
                  label={t(
                    part === "code" && !coding
                      ? "valueMaps.import.parts.value"
                      : `valueMaps.import.parts.${part}`,
                  )}
                  value={columns[part] === undefined ? "" : String(columns[part])}
                  data={[
                    { value: "", label: t("valueMaps.import.noColumn") },
                    ...headers.map((h, i) => ({
                      value: String(i),
                      label: h.trim() === "" ? `#${String(i + 1)}` : h,
                    })),
                  ]}
                  onChange={(e) => {
                    setColumn(part, e.currentTarget.value);
                  }}
                />
              ))}
            </Group>
            {coding && columns.system === undefined && (
              <TextInput
                label={t("valueMaps.import.fixedSystem")}
                description={t("valueMaps.import.fixedSystemHint")}
                placeholder="http://loinc.org"
                value={fixedSystem}
                onChange={(e) => {
                  setFixedSystem(e.currentTarget.value);
                }}
              />
            )}
            <SegmentedControl
              aria-label={t("valueMaps.import.mode")}
              value={mode}
              data={[
                { value: "merge", label: t("valueMaps.import.merge") },
                { value: "replace", label: t("valueMaps.import.replace") },
              ]}
              onChange={(value) => {
                setMode(value === "replace" ? "replace" : "merge");
              }}
            />
            {needs.map((need) => (
              <Text key={need} size="sm" c="red">
                {need}
              </Text>
            ))}
            {read !== undefined && merged !== undefined && needs.length === 0 && (
              <>
                <Text size="sm" role="status">
                  {t("valueMaps.import.read", {
                    count: read.entries.length,
                    rows: rows.length - 1,
                  })}{" "}
                  {read.repeated > 0 && t("valueMaps.import.repeated", { count: read.repeated })}
                </Text>
                {read.issues.length > 0 && (
                  <Alert
                    color="red"
                    title={t("valueMaps.import.issues", { count: read.issues.length })}
                  >
                    {read.issues.slice(0, LISTED).map(({ row, issue }) => (
                      <Text key={row} size="sm">
                        {t("valueMaps.import.rowIssue", {
                          row,
                          issue: t(`valueMaps.issues.${issue}`),
                        })}
                      </Text>
                    ))}
                  </Alert>
                )}
                {read.conflicts.length > 0 && (
                  <Alert
                    color="red"
                    title={t("valueMaps.import.conflicts", { count: read.conflicts.length })}
                  >
                    {read.conflicts.slice(0, LISTED).map(({ value, rows: at }) => (
                      <Text key={value} size="sm">
                        {t("valueMaps.import.conflict", { value, rows: at.join(", ") })}
                      </Text>
                    ))}
                  </Alert>
                )}
                {!blocked && (
                  <Alert color="blue" py={6}>
                    {mode === "merge"
                      ? t("valueMaps.import.mergeSummary", {
                          added: merged.added,
                          changed: merged.changed,
                          kept: merged.kept,
                        })
                      : t("valueMaps.import.replaceSummary", {
                          added: merged.added,
                          removed: merged.removed,
                        })}
                  </Alert>
                )}
                {read.entries.length > 0 && (
                  <Table aria-label={t("valueMaps.import.preview")} fz="xs">
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>{t("valueMaps.import.parts.sourceValue")}</Table.Th>
                        <Table.Th>{t("valueMaps.import.parts.sourceLabel")}</Table.Th>
                        <Table.Th>{t("valueMaps.import.parts.action")}</Table.Th>
                        <Table.Th>{t("valueMaps.import.target")}</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {read.entries.slice(0, LISTED).map(({ row, draft: entry }) => (
                        <Table.Tr key={row}>
                          <Table.Td>{entry.sourceValue}</Table.Td>
                          <Table.Td>{entry.sourceLabel}</Table.Td>
                          <Table.Td>{t(`valueMaps.actions.${entry.action}`)}</Table.Td>
                          <Table.Td ff="monospace">
                            {entry.action !== "use"
                              ? ""
                              : coding
                                ? `${entry.system} | ${entry.code}${entry.display === "" ? "" : ` "${entry.display}"`}`
                                : entry.value}
                          </Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                )}
              </>
            )}
          </>
        )}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            {t("columns.cancel")}
          </Button>
          <Button
            disabled={blocked}
            onClick={() => {
              if (merged !== undefined) onImport(merged.draft);
            }}
          >
            {t("valueMaps.import.apply")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
