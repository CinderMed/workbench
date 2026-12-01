/**
 * The import wizard (B1, B2; mock-up screen 1): a data file (CSV, TSV or an Excel sheet) becomes a
 * new source table, one column per header. The file is read in the browser and never sent: the
 * table keeps the column names, types and formats, and the import settings (N1, ADR-0031).
 *
 * 1. File: choose it, and the sheet of a workbook.
 * 2. Structure: a data file (variables = headers) or a dictionary (one row per variable); encoding
 *    and delimiter of a text file, header row and rows to skip, with a preview. The settings of an
 *    earlier import can be reused (the import profile).
 * 3. Data file: review each column's name and type.
 *    Dictionary (B3): a role for each column of the file, then the result and its fixable warnings.
 *    Code table (B3, #111): the code, label and system columns, and the column of the project whose
 *    allowed values they become, optionally with a draft value map.
 */
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  FileInput,
  Group,
  NativeSelect,
  NumberInput,
  ScrollArea,
  SegmentedControl,
  Stack,
  Stepper,
  Table,
  Text,
  TextInput,
} from "@mantine/core";
import {
  type ColumnType,
  type ProjectFile,
  type Source,
  isKnownTimeZone,
  objectKey,
} from "@cindermed/model";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Loaded, ProjectStore, StoreChange, StoreResult } from "../storage/project-store";
import { CodeTableStep } from "./CodeTableStep";
import { DictionaryReview, DictionaryRoles } from "./DictionarySteps";
import {
  type CodeChoices,
  type CodeColumns,
  codeTableIssues,
  draftValueMap,
  mergedValues,
  proposeCodeColumns,
  proposedValueMapName,
  readCodeTable,
  updatedColumn,
} from "./code-table";
import {
  type Continuation,
  type DictionaryChoices,
  type Role,
  buildDictionarySource,
  defaultTypeRule,
  dictionaryColumns,
  dictionaryIssues,
  proposeRoles,
  readDictionary,
} from "./dictionary";
import {
  type ColumnDraft,
  type DraftIssue,
  type ImportSettings,
  buildSource,
  keyIssues,
  columnDrafts,
  draftIssues,
  fileColumns,
} from "./source-draft";
import {
  DELIMITERS,
  type Delimiter,
  ENCODINGS,
  type Encoding,
  detectDelimiter,
  detectEncoding,
  readDelimited,
} from "./text-file";
import { type Workbook, XlsxError, openWorkbook } from "./xlsx";

/** Largest text file read: the workbench works on a dictionary or sample rows (N1). */
export const MAX_TEXT_BYTES = 50 * 1024 * 1024;
/** Rows shown in the preview. */
const PREVIEW_ROWS = 20;

/** The types a column can be given here; multiple choice needs its encoding (B4). */
const TYPES: readonly ColumnType[] = [
  "string",
  "integer",
  "decimal",
  "date",
  "dateTime",
  "boolean",
  "categorical",
];

type Opened =
  | { readonly kind: "text"; readonly name: string; readonly bytes: Uint8Array }
  | { readonly kind: "xlsx"; readonly name: string; readonly workbook: Workbook };

interface Settings {
  readonly sheet: string;
  readonly encoding: Encoding;
  readonly delimiter: Delimiter;
  readonly headerRow: number;
  readonly skipRows: number;
}

export interface ImportWizardProps {
  readonly project: ProjectFile;
  /** The version of every object, for the column a code table updates. */
  readonly versions: ReadonlyMap<string, string>;
  readonly store: Pick<ProjectStore, "apply" | "newId">;
  readonly onLoaded: (loaded: Loaded) => void;
  /** After the import, with the notice that says what was created or changed. */
  readonly onImported: (notice: string) => void;
  readonly onCancel: () => void;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const baseName = (fileName: string) => fileName.replace(/\.[^.]*$/, "");

export function ImportWizard({
  project,
  versions,
  store,
  onLoaded,
  onImported,
  onCancel,
}: ImportWizardProps) {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [opened, setOpened] = useState<Opened>();
  const [fileError, setFileError] = useState<string>();
  const [settings, setSettings] = useState<Settings>({
    sheet: "",
    encoding: "utf-8",
    delimiter: ",",
    headerRow: 1,
    skipRows: 0,
  });
  const [tableName, setTableName] = useState("");
  const [timeZone, setTimeZone] = useState("");
  const [description, setDescription] = useState("");
  const [rowKey, setRowKey] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<ColumnDraft[]>([]);
  const [fileKind, setFileKind] = useState<"data" | "dictionary" | "codeTable">("data");
  const [codeColumns, setCodeColumns] = useState<CodeColumns>({});
  const [codeChoices, setCodeChoices] = useState<CodeChoices>({
    sourceId: "",
    columnId: "",
    mode: "merge",
    valueMap: false,
    valueMapName: "",
    valueMapTarget: "CodeableConcept",
    system: "",
  });
  const [roles, setRoles] = useState<Record<string, Role>>({});
  const [continuation, setContinuation] = useState<Continuation>("allowedValuesOfPrevious");
  const [dictChoices, setDictChoices] = useState<Omit<DictionaryChoices, "tableName" | "timeZone">>(
    { typeRules: {}, typeOverrides: {}, uncoded: {}, multiSeparator: "" },
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();

  const choose = async (chosen: File | null) => {
    setFile(chosen);
    setOpened(undefined);
    setFileError(undefined);
    if (chosen === null) return;
    try {
      const bytes = new Uint8Array(await chosen.arrayBuffer());
      if (/\.xlsx$/i.test(chosen.name)) {
        const workbook = openWorkbook(bytes);
        const sheet = workbook.sheets[0];
        if (sheet === undefined) throw new XlsxError(t("import.noSheets"));
        setOpened({ kind: "xlsx", name: chosen.name, workbook });
        setSettings((s) => ({ ...s, sheet, headerRow: 1, skipRows: 0 }));
        setTableName(sheet);
      } else {
        if (bytes.byteLength > MAX_TEXT_BYTES) throw new Error(t("import.tooLarge"));
        const encoding = detectEncoding(bytes);
        const text = new TextDecoder(encoding === "utf-8-bom" ? "utf-8" : encoding).decode(
          bytes.subarray(0, 64 * 1024),
        );
        setOpened({ kind: "text", name: chosen.name, bytes });
        setSettings((s) => ({
          ...s,
          encoding,
          delimiter: detectDelimiter(text, chosen.name),
          headerRow: 1,
          skipRows: 0,
        }));
        setTableName(baseName(chosen.name));
      }
    } catch (error) {
      setFileError(message(error));
    }
  };

  // The rows of the file under the current settings (read again only when they change).
  const read = useMemo((): { rows: string[][] } | { error: string } | undefined => {
    if (opened === undefined) return undefined;
    try {
      return {
        rows:
          opened.kind === "xlsx"
            ? opened.workbook.readSheet(settings.sheet)
            : readDelimited(opened.bytes, settings),
      };
    } catch (error) {
      return { error: message(error) };
    }
  }, [opened, settings]);
  const rows = useMemo(() => (read !== undefined && "rows" in read ? read.rows : []), [read]);
  const table = useMemo(() => fileColumns(rows, settings), [rows, settings]);

  const toReview = () => {
    setDrafts(columnDrafts(table.columns));
    setRowKey([]);
    setSaveError(undefined);
    setStep(2);
  };

  // The dictionary path (B3).
  const dictColumns = useMemo(() => dictionaryColumns(rows, settings), [rows, settings]);
  const dictRead = useMemo(
    () => readDictionary(rows, settings, dictColumns, roles, continuation),
    [rows, settings, dictColumns, roles, continuation],
  );
  const toRoles = () => {
    // Roles kept from a reused profile for the headers it names (the others ignored); else proposed.
    const keys = dictColumns.map((c) => c.key);
    if (keys.some((k) => roles[k] !== undefined))
      setRoles(Object.fromEntries(keys.map((k) => [k, roles[k] ?? "ignore"])));
    else setRoles(proposeRoles(dictColumns));
    setStep(2);
  };
  const toDictionaryReview = () => {
    const typeRules = { ...dictChoices.typeRules };
    for (const v of dictRead.variables) {
      const rule = defaultTypeRule(v.fileType);
      if (v.fileType !== "" && typeRules[v.fileType] === undefined && rule !== undefined)
        typeRules[v.fileType] = rule;
    }
    setDictChoices((c) => ({ ...c, typeRules }));
    setSaveError(undefined);
    setStep(3);
  };
  const choices: DictionaryChoices = { tableName, timeZone, ...dictChoices };
  const dictIssues = dictionaryIssues(
    dictRead,
    choices,
    roles,
    project.sources.map((s) => s.name),
    isKnownTimeZone,
  );
  const dictErrors = dictIssues.filter((i) => i.severity === "error");

  // The code-table path (B3, #111).
  const codeRead = useMemo(
    () => readCodeTable(rows, settings, codeColumns),
    [rows, settings, codeColumns],
  );
  const codeTarget = project.sources
    .find((s) => s.id === codeChoices.sourceId)
    ?.columns.find((c) => c.id === codeChoices.columnId);
  const codeIssues = codeTableIssues(
    codeRead,
    codeColumns,
    codeChoices,
    codeTarget,
    project.valueMaps.map((v) => v.name),
  );
  const codeErrors = codeIssues.filter((i) => i.severity === "error");
  const codeMerge =
    codeTarget === undefined ? undefined : mergedValues(codeTarget, codeRead, codeChoices.mode);
  const toCodes = () => {
    const proposed = codeColumns.code === undefined ? proposeCodeColumns(dictColumns) : codeColumns;
    setCodeColumns(proposed);
    // A column of the project named like the code column is the likely target (itemid).
    const header = dictColumns.find((c) => c.index === proposed.code)?.header ?? "";
    if (codeChoices.columnId === "" && header !== "")
      for (const source of project.sources) {
        const column = source.columns.find((c) => c.name === header || c.originalName === header);
        if (column !== undefined) {
          setCodeChoices((c) => ({
            ...c,
            sourceId: source.id,
            columnId: column.id,
            valueMapName: proposedValueMapName(column.name),
          }));
          break;
        }
      }
    setSaveError(undefined);
    setStep(2);
  };

  /** Earlier imports whose settings can be reused (the import profile, B3). */
  const profiles = project.sources.filter((s) => s.import?.headerRow !== undefined);
  const reuse = (source: Source) => {
    const profile = source.import;
    if (profile === undefined) return;
    setFileKind(profile.fileKind === "dictionary" ? "dictionary" : "data");
    setSettings((current) => ({
      ...current,
      headerRow: profile.headerRow ?? current.headerRow,
      skipRows: profile.skipRows ?? current.skipRows,
      ...(opened?.kind === "text" && ENCODINGS.includes(profile.encoding as Encoding)
        ? { encoding: profile.encoding as Encoding }
        : {}),
      ...(opened?.kind === "text" && DELIMITERS.includes(profile.delimiter as Delimiter)
        ? { delimiter: profile.delimiter as Delimiter }
        : {}),
    }));
    setRoles({ ...(profile.columnRoles ?? {}) });
    setContinuation(profile.continuationRows ?? "allowedValuesOfPrevious");
    setDictChoices((c) => ({ ...c, typeRules: { ...(profile.typeRules ?? {}) } }));
  };

  const draft = { tableName, timeZone, columns: drafts, description, rowKey };
  const keyWarnings = useMemo(() => keyIssues(table.columns, rowKey), [table, rowKey]);
  const issues = [
    ...draftIssues(
      draft,
      project.sources.map((s) => s.name),
    ),
    ...keyWarnings,
  ];
  const errors = issues.filter((i) => i.severity === "error");
  const needsZone = drafts.some((d) => d.included && d.dataType === "dateTime");
  const issueText = (issue: DraftIssue) => {
    const column = "letter" in issue ? drafts.find((d) => d.letter === issue.letter) : undefined;
    return t(`import.issues.${issue.code}`, {
      letter: column?.letter ?? "",
      header: column?.header ?? "",
      name: column?.name ?? "",
      count: "count" in issue ? issue.count : 0,
    });
  };
  const setDraft = (letter: string, change: Partial<ColumnDraft>) => {
    setDrafts((current) => current.map((d) => (d.letter === letter ? { ...d, ...change } : d)));
  };

  /** Saves a batch and reports how it went; `done` says what was imported. */
  const save = async (changes: StoreChange[], done: string) => {
    setSaving(true);
    let result: StoreResult;
    try {
      result = await store.apply(changes);
    } catch (error) {
      setSaving(false);
      setSaveError(message(error));
      return;
    }
    setSaving(false);
    if (result.ok) {
      onLoaded(result);
      onImported(done);
      return;
    }
    if (result.reason === "conflict") onLoaded(result.current);
    setSaveError(
      result.reason === "invalid"
        ? result.results.map((r) => r.message).join("; ")
        : result.reason === "conflict"
          ? t("grid.conflict")
          : t("grid.notSaved", { message: result.message }),
    );
  };

  const confirmCodes = async () => {
    if (codeTarget === undefined || codeMerge === undefined) return;
    const version = versions.get(objectKey("column", codeTarget.id));
    const changes: StoreChange[] = [
      {
        op: "update",
        kind: "column",
        id: codeTarget.id,
        value: updatedColumn(codeTarget, codeMerge.values),
        ...(version === undefined ? {} : { readVersion: version }),
      },
    ];
    if (codeChoices.valueMap)
      changes.push({
        op: "create",
        kind: "valueMap",
        value: draftValueMap(codeRead, codeChoices, store.newId("valueMap"), codeTarget),
      });
    await save(
      changes,
      codeChoices.valueMap
        ? t("source.codesImportedWithMap", {
            name: codeTarget.name,
            map: codeChoices.valueMapName.trim(),
          })
        : t("source.codesImported", { name: codeTarget.name }),
    );
  };

  const confirm = async () => {
    if (opened === undefined) return;
    if (fileKind === "codeTable") {
      await confirmCodes();
      return;
    }
    const importSettings: ImportSettings = {
      fileName: opened.name,
      headerRow: settings.headerRow,
      skipRows: settings.skipRows,
      ...(opened.kind === "xlsx"
        ? { sheet: settings.sheet }
        : { encoding: settings.encoding, delimiter: settings.delimiter }),
    };
    const source =
      fileKind === "dictionary"
        ? buildDictionarySource(
            dictRead,
            choices,
            { ...importSettings, roles, continuation },
            (kind) => store.newId(kind),
            new Date(),
          )
        : buildSource(draft, importSettings, (kind) => store.newId(kind), new Date());
    await save(
      [{ op: "create", kind: "source", value: source }],
      t("source.imported", { name: source.name }),
    );
  };

  const fileStep = (
    <Stack gap="sm">
      <Alert color="blue" title={t("import.privacyTitle")}>
        {t("import.privacy")}
      </Alert>
      <FileInput
        label={t("import.fileLabel")}
        description={t("import.fileHint")}
        accept=".csv,.tsv,.txt,.xlsx"
        value={file}
        onChange={(chosen) => void choose(chosen)}
        error={fileError}
      />
      {opened?.kind === "xlsx" && (
        <NativeSelect
          label={t("import.sheet")}
          value={settings.sheet}
          data={opened.workbook.sheets.map((s) => ({ value: s, label: s }))}
          onChange={(e) => {
            const sheet = e.currentTarget.value;
            setSettings((s) => ({ ...s, sheet }));
            setTableName(sheet);
          }}
        />
      )}
    </Stack>
  );

  const structureStep = (
    <Stack gap="sm">
      <Group align="flex-end" gap="sm">
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            {t("import.fileKind")}
          </Text>
          <SegmentedControl
            value={fileKind}
            onChange={(value) => {
              setFileKind(value === "dictionary" || value === "codeTable" ? value : "data");
            }}
            data={[
              { value: "data", label: t("import.fileKinds.data") },
              { value: "dictionary", label: t("import.fileKinds.dictionary") },
              { value: "codeTable", label: t("import.fileKinds.codeTable") },
            ]}
          />
        </Stack>
        {profiles.length > 0 && (
          <NativeSelect
            label={t("import.reuse")}
            value=""
            data={[
              { value: "", label: t("import.reuseNone"), disabled: true },
              ...profiles.map((p) => ({ value: p.id, label: p.name })),
            ]}
            onChange={(e) => {
              const chosen = profiles.find((p) => p.id === e.currentTarget.value);
              if (chosen !== undefined) reuse(chosen);
            }}
          />
        )}
      </Group>
      <Group align="flex-end" gap="sm">
        {opened?.kind === "text" && (
          <>
            <NativeSelect
              label={t("import.encoding")}
              value={settings.encoding}
              data={ENCODINGS.map((e) => ({ value: e, label: e }))}
              onChange={(e) => {
                const encoding = e.currentTarget.value as Encoding;
                setSettings((s) => ({ ...s, encoding }));
              }}
            />
            <NativeSelect
              label={t("import.delimiter")}
              value={settings.delimiter}
              data={DELIMITERS.map((d) => ({
                value: d,
                label: t(`import.delimiters.${DELIMITER_KEYS[d]}`),
              }))}
              onChange={(e) => {
                const delimiter = e.currentTarget.value as Delimiter;
                setSettings((s) => ({ ...s, delimiter }));
              }}
            />
          </>
        )}
        <NumberInput
          label={t("import.headerRow")}
          min={1}
          max={Math.max(1, rows.length)}
          allowDecimal={false}
          value={settings.headerRow}
          onChange={(value) => {
            const n = typeof value === "number" ? value : Number(value);
            if (Number.isInteger(n) && n >= 1) setSettings((s) => ({ ...s, headerRow: n }));
          }}
        />
        <NumberInput
          label={t("import.skipRows")}
          description={t("import.skipRowsHint")}
          min={0}
          allowDecimal={false}
          value={settings.skipRows}
          onChange={(value) => {
            const n = typeof value === "number" ? value : Number(value);
            if (Number.isInteger(n) && n >= 0) setSettings((s) => ({ ...s, skipRows: n }));
          }}
        />
      </Group>
      {read !== undefined && "error" in read && <Alert color="red" title={read.error} />}
      <Text size="sm" c="dimmed">
        {t("import.summary", { columns: table.columns.length, rows: table.rowCount })}
      </Text>
      <ScrollArea h={360}>
        <Table aria-label={t("import.preview")} withTableBorder withColumnBorders fz="xs">
          <Table.Tbody>
            {rows
              .slice(0, Math.max(PREVIEW_ROWS, settings.headerRow + settings.skipRows + 5))
              .map((row, i) => {
                const n = i + 1;
                const isHeader = n === settings.headerRow;
                const outside =
                  n < settings.headerRow ||
                  (n > settings.headerRow && n <= settings.headerRow + settings.skipRows);
                return (
                  <Table.Tr
                    key={n}
                    style={{
                      ...(isHeader ? { fontWeight: 700 } : {}),
                      ...(outside ? { color: "var(--mantine-color-dimmed)" } : {}),
                    }}
                  >
                    <Table.Td c="dimmed">{n}</Table.Td>
                    {row.map((cell, j) => (
                      <Table.Td key={j} style={{ whiteSpace: "pre-wrap" }}>
                        {cell}
                      </Table.Td>
                    ))}
                  </Table.Tr>
                );
              })}
          </Table.Tbody>
        </Table>
      </ScrollArea>
    </Stack>
  );

  const reviewStep = (
    <Stack gap="sm">
      <Group align="flex-end" gap="sm">
        <TextInput
          label={t("import.tableName")}
          value={tableName}
          onChange={(e) => {
            setTableName(e.currentTarget.value);
          }}
        />
        {needsZone && (
          <TextInput
            label={t("import.timeZone")}
            description={t("import.timeZoneHint")}
            placeholder="Europe/Rome"
            value={timeZone}
            onChange={(e) => {
              setTimeZone(e.currentTarget.value);
            }}
          />
        )}
      </Group>
      <TextInput
        label={t("import.description")}
        description={t("import.descriptionHint")}
        value={description}
        onChange={(e) => {
          setDescription(e.currentTarget.value);
        }}
      />
      <Text size="sm" c="dimmed">
        {t("import.summary", {
          columns: drafts.filter((d) => d.included).length,
          rows: table.rowCount,
        })}
      </Text>
      <Text size="sm">
        {rowKey.length === 0
          ? t("import.noRowKey")
          : t("import.rowKeyIs", {
              columns: rowKey
                .map((letter) => drafts.find((d) => d.letter === letter)?.name ?? letter)
                .join(" + "),
            })}
      </Text>
      <ScrollArea h={360}>
        <Table aria-label={t("import.columns")} fz="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t("import.include")}</Table.Th>
              <Table.Th>{t("import.header")}</Table.Th>
              <Table.Th>{t("import.name")}</Table.Th>
              <Table.Th>{t("import.type")}</Table.Th>
              <Table.Th>{t("import.key")}</Table.Th>
              <Table.Th>{t("import.notes")}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {drafts.map((d) => {
              const notes = issues.filter((i) => "letter" in i && i.letter === d.letter);
              const format =
                d.dataType === d.inferred.dataType
                  ? (d.inferred.dateFormat ??
                    (d.inferred.decimalSeparator === "," ? t("import.commaDecimals") : undefined))
                  : undefined;
              return (
                <Table.Tr key={d.letter}>
                  <Table.Td>
                    <Checkbox
                      aria-label={t("import.includeOne", { letter: d.letter })}
                      checked={d.included}
                      disabled={d.header.trim() === ""}
                      onChange={(e) => {
                        setDraft(d.letter, { included: e.currentTarget.checked });
                      }}
                    />
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm" ff="monospace" style={{ whiteSpace: "pre-wrap" }}>
                      {`${d.letter} · ${d.header}`}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <TextInput
                      aria-label={t("import.nameOf", { letter: d.letter })}
                      size="xs"
                      value={d.name}
                      disabled={!d.included}
                      onChange={(e) => {
                        setDraft(d.letter, { name: e.currentTarget.value });
                      }}
                    />
                  </Table.Td>
                  <Table.Td>
                    <NativeSelect
                      aria-label={t("import.typeOf", { letter: d.letter })}
                      size="xs"
                      value={d.dataType}
                      disabled={!d.included}
                      data={TYPES.map((type) => ({
                        value: type,
                        label: t(`grid.dataType.${type}`),
                      }))}
                      onChange={(e) => {
                        setDraft(d.letter, { dataType: e.currentTarget.value as ColumnType });
                      }}
                    />
                  </Table.Td>
                  <Table.Td>
                    <Checkbox
                      aria-label={t("import.keyOf", { letter: d.letter })}
                      checked={rowKey.includes(d.letter)}
                      disabled={!d.included && !rowKey.includes(d.letter)}
                      onChange={(e) => {
                        const checked = e.currentTarget.checked;
                        setRowKey((current) =>
                          checked
                            ? [...current.filter((l) => l !== d.letter), d.letter]
                            : current.filter((l) => l !== d.letter),
                        );
                      }}
                    />
                  </Table.Td>
                  <Table.Td>
                    <Stack gap={2}>
                      {format !== undefined && (
                        <Text size="xs" c="dimmed">
                          {format}
                        </Text>
                      )}
                      {notes.map((issue) => (
                        <Badge
                          key={issue.code}
                          size="sm"
                          variant="light"
                          color={issue.severity === "error" ? "red" : "yellow"}
                          style={{ textTransform: "none", whiteSpace: "normal", height: "auto" }}
                        >
                          {issueText(issue)}
                        </Badge>
                      ))}
                    </Stack>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </ScrollArea>
      {errors
        .filter((i) => !("letter" in i))
        .map((issue) => (
          <Alert key={issue.code} color="red" title={issueText(issue)} />
        ))}
      {keyWarnings.map((issue) => (
        <Alert key={issue.code} color="yellow" title={issueText(issue)} />
      ))}
      {saveError !== undefined && (
        <Alert color="red" title={t("import.saveFailed", { message: saveError })} />
      )}
    </Stack>
  );

  const lastStep = fileKind === "dictionary" ? 3 : 2;
  const confirmLabel = fileKind === "codeTable" ? t("import.codes.confirm") : t("import.confirm");
  const dictionaryReviewStep = (
    <Stack gap="sm">
      <TextInput
        label={t("import.tableName")}
        value={tableName}
        onChange={(e) => {
          setTableName(e.currentTarget.value);
        }}
        w={420}
      />
      <DictionaryReview
        read={dictRead}
        choices={choices}
        onChoices={(change) => {
          if (change.timeZone !== undefined) setTimeZone(change.timeZone);
          setDictChoices((c) => ({
            typeRules: change.typeRules ?? c.typeRules,
            typeOverrides: change.typeOverrides ?? c.typeOverrides,
            uncoded: change.uncoded ?? c.uncoded,
            multiSeparator: change.multiSeparator ?? c.multiSeparator,
          }));
        }}
        issues={dictIssues}
      />
      {dictErrors
        .filter((i) =>
          ["tableNameMissing", "tableNameTaken", "timeZoneMissing", "timeZoneUnknown"].includes(
            i.code,
          ),
        )
        .map((issue) => (
          <Alert key={issue.code} color="red" title={t(`import.issues.${issue.code}`)} />
        ))}
      {saveError !== undefined && (
        <Alert color="red" title={t("import.saveFailed", { message: saveError })} />
      )}
    </Stack>
  );

  return (
    <Stack gap="md">
      <Stepper active={step} size="sm" allowNextStepsSelect={false}>
        <Stepper.Step label={t("import.stepFile")}>{fileStep}</Stepper.Step>
        <Stepper.Step label={t("import.stepStructure")}>{structureStep}</Stepper.Step>
        {fileKind === "dictionary" && (
          <Stepper.Step label={t("import.stepRoles")}>
            <DictionaryRoles
              rows={rows}
              headerRow={settings.headerRow}
              columns={dictColumns}
              roles={roles}
              onRole={(key, role) => {
                setRoles((current) => ({ ...current, [key]: role }));
              }}
              continuation={continuation}
              onContinuation={setContinuation}
              read={dictRead}
            />
          </Stepper.Step>
        )}
        {fileKind === "codeTable" ? (
          <Stepper.Step label={t("import.stepCodes")}>
            <CodeTableStep
              project={project}
              fileColumns={dictColumns}
              columns={codeColumns}
              onColumns={setCodeColumns}
              choices={codeChoices}
              onChoices={(change) => {
                setCodeChoices((c) => ({ ...c, ...change }));
              }}
              read={codeRead}
              target={codeTarget}
              changes={codeMerge?.changes}
              issues={codeIssues}
            />
            {saveError !== undefined && (
              <Alert mt="sm" color="red" title={t("import.saveFailed", { message: saveError })} />
            )}
          </Stepper.Step>
        ) : (
          <Stepper.Step label={t("import.stepReview")}>
            {fileKind === "dictionary" ? dictionaryReviewStep : reviewStep}
          </Stepper.Step>
        )}
      </Stepper>
      <Group justify="space-between">
        <Button variant="subtle" onClick={onCancel}>
          {t("import.cancel")}
        </Button>
        <Group gap="xs">
          {step > 0 && (
            <Button
              variant="default"
              onClick={() => {
                setStep(step - 1);
              }}
            >
              {t("import.back")}
            </Button>
          )}
          {step === 0 && (
            <Button
              disabled={opened === undefined}
              onClick={() => {
                setStep(1);
              }}
            >
              {t("import.next")}
            </Button>
          )}
          {step === 1 && (
            <Button
              disabled={rows.length < settings.headerRow}
              onClick={
                fileKind === "dictionary" ? toRoles : fileKind === "codeTable" ? toCodes : toReview
              }
            >
              {t("import.next")}
            </Button>
          )}
          {step === 2 && fileKind === "dictionary" && (
            <Button disabled={dictRead.variables.length === 0} onClick={toDictionaryReview}>
              {t("import.next")}
            </Button>
          )}
          {step === lastStep && (
            <Button
              disabled={
                (fileKind === "dictionary"
                  ? dictErrors
                  : fileKind === "codeTable"
                    ? codeErrors
                    : errors
                ).length > 0
              }
              loading={saving}
              onClick={() => void confirm()}
            >
              {confirmLabel}
            </Button>
          )}
        </Group>
      </Group>
    </Stack>
  );
}

const DELIMITER_KEYS: Readonly<Record<Delimiter, string>> = {
  ",": "comma",
  ";": "semicolon",
  "\t": "tab",
  "|": "pipe",
};
