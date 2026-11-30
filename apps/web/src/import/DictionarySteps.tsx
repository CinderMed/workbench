/**
 * The dictionary steps of the import wizard (B3; mock-up screen 1): a role for each column of the
 * file, with a preview of what each row becomes, then the result with its fixable warnings.
 */
import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  NativeSelect,
  ScrollArea,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
} from "@mantine/core";
import type { ColumnType } from "@cindermed/model";
import { useTranslation } from "react-i18next";
import {
  type Continuation,
  type DictionaryChoices,
  type DictionaryColumn,
  type DictionaryIssue,
  ROLES,
  type ReadDictionary,
  type Role,
  typeOf,
} from "./dictionary";

/** The types a variable can be given. */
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

/** Separators offered for multiple choices. */
const SEPARATORS = [",", ";", "|", " "] as const;
const SEPARATOR_KEYS: Readonly<Record<string, string>> = {
  ",": "comma",
  ";": "semicolon",
  "|": "pipe",
  " ": "space",
};

const ROW_COLORS = { variable: undefined, value: "blue", section: undefined, skipped: "dimmed" };

export interface DictionaryRolesProps {
  readonly rows: readonly (readonly string[])[];
  readonly headerRow: number;
  readonly columns: readonly DictionaryColumn[];
  readonly roles: Readonly<Record<string, Role>>;
  readonly onRole: (key: string, role: Role) => void;
  readonly continuation: Continuation;
  readonly onContinuation: (continuation: Continuation) => void;
  readonly read: ReadDictionary;
}

export function DictionaryRoles({
  rows,
  headerRow,
  columns,
  roles,
  onRole,
  continuation,
  onContinuation,
  read,
}: DictionaryRolesProps) {
  const { t } = useTranslation();
  const shown = [...read.rowKinds.entries()].slice(0, 40);
  return (
    <Stack gap="sm">
      <NativeSelect
        label={t("import.dictionary.continuation")}
        value={continuation}
        data={[
          { value: "allowedValuesOfPrevious", label: t("import.dictionary.continuationValues") },
          { value: "ignore", label: t("import.dictionary.continuationIgnore") },
        ]}
        onChange={(e) => {
          onContinuation(e.currentTarget.value as Continuation);
        }}
        w={420}
      />
      <ScrollArea h={380}>
        <Table aria-label={t("import.dictionary.rolesTable")} withTableBorder fz="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th />
              {columns.map((c) => (
                <Table.Th key={c.key}>{`${c.letter} · ${c.header}`}</Table.Th>
              ))}
            </Table.Tr>
            <Table.Tr>
              <Table.Th>{t("import.dictionary.role")}</Table.Th>
              {columns.map((c) => (
                <Table.Th key={c.key}>
                  <NativeSelect
                    size="xs"
                    aria-label={t("import.dictionary.roleOf", {
                      column: `${c.letter} · ${c.header}`,
                    })}
                    value={roles[c.key] ?? "ignore"}
                    data={ROLES.map((r) => ({
                      value: r,
                      label: t(`import.dictionary.roles.${r}`),
                    }))}
                    onChange={(e) => {
                      onRole(c.key, e.currentTarget.value as Role);
                    }}
                  />
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {shown.map(([n, kind]) => {
              const row = rows[n - 1] ?? [];
              const color = ROW_COLORS[kind];
              return (
                <Table.Tr
                  key={n}
                  data-kind={kind}
                  style={{
                    ...(kind === "section" ? { fontWeight: 700 } : {}),
                    ...(color === undefined
                      ? {}
                      : {
                          color: `var(--mantine-color-${color === "dimmed" ? "dimmed" : "blue-7"})`,
                        }),
                  }}
                >
                  <Table.Td c="dimmed">{n}</Table.Td>
                  {columns.map((c) => (
                    <Table.Td key={c.key} style={{ whiteSpace: "pre-wrap" }}>
                      {row[c.index] ?? ""}
                    </Table.Td>
                  ))}
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </ScrollArea>
      <Text size="xs" c="dimmed">
        {t("import.dictionary.rowsHint", { header: headerRow })}
      </Text>
    </Stack>
  );
}

export interface DictionaryReviewProps {
  readonly read: ReadDictionary;
  readonly choices: DictionaryChoices;
  readonly onChoices: (change: Partial<DictionaryChoices>) => void;
  readonly issues: readonly DictionaryIssue[];
}

export function DictionaryReview({ read, choices, onChoices, issues }: DictionaryReviewProps) {
  const { t } = useTranslation();
  const values = read.variables.reduce((n, v) => n + v.values.length, 0);
  const fileTypes = [...new Set(read.variables.map((v) => v.fileType).filter((ft) => ft !== ""))];
  const needsZone = read.variables.some((v) => typeOf(v, choices) === "dateTime");
  const warnings = issues.filter((i) => i.severity === "warning");
  const typeSelect = (
    value: ColumnType | undefined,
    label: string,
    onPick: (type: ColumnType) => void,
  ) => (
    <NativeSelect
      size="xs"
      aria-label={label}
      value={value ?? ""}
      data={[
        { value: "", label: t("import.dictionary.chooseType"), disabled: true },
        ...TYPES.map((type) => ({ value: type, label: t(`grid.dataType.${type}`) })),
      ]}
      onChange={(e) => {
        onPick(e.currentTarget.value as ColumnType);
      }}
    />
  );

  /** The fix offered for an issue, inline. */
  const fix = (issue: DictionaryIssue) => {
    switch (issue.code) {
      case "typeMissing":
        return typeSelect(
          choices.typeOverrides[issue.row],
          t("import.dictionary.typeOfVariable", { name: issue.name }),
          (type) => {
            onChoices({ typeOverrides: { ...choices.typeOverrides, [issue.row]: type } });
          },
        );
      case "valuesWithoutCode":
        return (
          <Group gap="xs">
            <Button
              size="xs"
              variant="light"
              onClick={() => {
                onChoices({ uncoded: { ...choices.uncoded, [issue.row]: "useLabel" } });
              }}
            >
              {t("import.dictionary.useLabel")}
            </Button>
            <Button
              size="xs"
              variant="default"
              onClick={() => {
                onChoices({ uncoded: { ...choices.uncoded, [issue.row]: "leaveOut" } });
              }}
            >
              {t("import.dictionary.leaveOut")}
            </Button>
          </Group>
        );
      case "separatorMissing":
        return (
          <NativeSelect
            size="xs"
            aria-label={t("import.dictionary.separator")}
            value={choices.multiSeparator}
            data={[
              { value: "", label: t("import.dictionary.chooseSeparator"), disabled: true },
              ...SEPARATORS.map((s) => ({
                value: s,
                label: t(`import.dictionary.separators.${SEPARATOR_KEYS[s] ?? "comma"}`),
              })),
            ]}
            onChange={(e) => {
              onChoices({ multiSeparator: e.currentTarget.value });
            }}
          />
        );
      default:
        return undefined;
    }
  };
  const issueText = (issue: DictionaryIssue) =>
    t(`import.dictionary.issues.${issue.code}`, {
      name: "name" in issue ? issue.name : "",
      row: "row" in issue ? issue.row : 0,
      count: "count" in issue ? issue.count : 0,
      fileType: "fileType" in issue ? issue.fileType : "",
    });
  const errors = issues.filter(
    (i) =>
      i.severity === "error" &&
      !["tableNameMissing", "tableNameTaken", "timeZoneMissing", "timeZoneUnknown"].includes(
        i.code,
      ),
  );

  return (
    <Stack gap="sm">
      <Group gap="xs">
        <Badge color="green" variant="light">
          {t("import.dictionary.variables", { count: read.variables.length })}
        </Badge>
        <Badge variant="light">
          {t("import.dictionary.sections", { count: read.sections.length })}
        </Badge>
        <Badge variant="light">{t("import.dictionary.values", { count: values })}</Badge>
        <Badge color={warnings.length > 0 ? "yellow" : "gray"} variant="light">
          {t("import.dictionary.warnings", { count: warnings.length })}
        </Badge>
      </Group>
      {needsZone && (
        <TextInput
          label={t("import.timeZone")}
          description={t("import.timeZoneHint")}
          placeholder="Europe/Rome"
          value={choices.timeZone}
          onChange={(e) => {
            onChoices({ timeZone: e.currentTarget.value });
          }}
          w={420}
        />
      )}
      {fileTypes.length > 0 && (
        <Card withBorder padding="sm">
          <Text fw={500} size="sm" mb={4}>
            {t("import.dictionary.typeRules")}
          </Text>
          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xs">
            {fileTypes.map((fileType) => (
              <Group key={fileType} gap="xs" wrap="nowrap">
                <Text size="sm" ff="monospace" style={{ flex: 1 }}>
                  {fileType}
                </Text>
                {typeSelect(
                  choices.typeRules[fileType],
                  t("import.dictionary.ruleFor", { fileType }),
                  (type) => {
                    onChoices({ typeRules: { ...choices.typeRules, [fileType]: type } });
                  },
                )}
              </Group>
            ))}
          </SimpleGrid>
        </Card>
      )}
      <ScrollArea h={300}>
        <Stack gap="xs">
          {[...errors, ...warnings].map((issue, i) => (
            <Alert
              key={`${issue.code}-${"row" in issue ? String(issue.row) : String(i)}`}
              color={issue.severity === "error" ? "red" : "yellow"}
              title={issueText(issue)}
              py={6}
            >
              {fix(issue)}
            </Alert>
          ))}
        </Stack>
      </ScrollArea>
    </Stack>
  );
}
