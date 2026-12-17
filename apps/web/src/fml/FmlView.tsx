/**
 * The FML view (G6, #49): the generated map of each table, read only, for the roles of the FML
 * view (owner and engineer, "Permissions"). Each rule a mapping row wrote starts with that row's
 * code: choosing it shows the row in the grid. A row shown from the grid ("Show its FML")
 * highlights its rules and scrolls to the first one.
 */
import { Box, Group, Paper, SegmentedControl, Text, UnstyledButton } from "@mantine/core";
import type { ProjectFile } from "@cindermed/model";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { RuleSpan } from "../api/client";
import { type TokenKind, highlight } from "./highlight";

export interface FmlTable {
  readonly source: string;
  readonly fml: string;
  readonly rules: readonly RuleSpan[];
}

export interface FmlViewProps {
  readonly project: ProjectFile;
  readonly tables: readonly FmlTable[];
  /** The row to show, from the grid; the nonce shows it again when asked twice. */
  readonly focus?: { readonly mappingId: string; readonly nonce: number } | undefined;
  /** Shows a mapping row in the grid. */
  readonly onGoToRow: (mappingId: string) => void;
}

const COLORS: Readonly<Record<TokenKind, string | undefined>> = {
  keyword: "var(--mantine-color-violet-7)",
  string: "var(--mantine-color-green-8)",
  name: "var(--mantine-color-orange-8)",
  identifier: "var(--mantine-color-blue-7)",
  comment: "var(--mantine-color-gray-6)",
  text: undefined,
};

/** The table whose map has rules of the row, if any. */
const tableOf = (tables: readonly FmlTable[], mappingId: string): string | undefined =>
  tables.find((t) => t.rules.some((r) => r.mappingId === mappingId))?.source;

export function FmlView({ project, tables, focus, onGoToRow }: FmlViewProps) {
  const { t } = useTranslation();
  const codes = useMemo(() => new Map(project.mappings.map((m) => [m.id, m.code])), [project]);
  const [chosen, setChosen] = useState<string>();
  const focusedTable = focus === undefined ? undefined : tableOf(tables, focus.mappingId);
  // The table asked for from the grid wins until another one is chosen here.
  const [choiceNonce, setChoiceNonce] = useState<number>();
  const source =
    focusedTable !== undefined && choiceNonce !== focus?.nonce
      ? focusedTable
      : (chosen ?? tables[0]?.source);
  const table = tables.find((t) => t.source === source) ?? tables[0];
  const highlighted = focus?.mappingId;
  const firstLine = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const line = firstLine.current;
    // jsdom has no scrolling.
    if (focus !== undefined && line !== null && "scrollIntoView" in line)
      line.scrollIntoView({ block: "center" });
  }, [focus, source]);

  if (table === undefined) return null;
  const lines = table.fml.endsWith("\n")
    ? table.fml.slice(0, -1).split("\n")
    : table.fml.split("\n");
  // The span of each line, and the lines where a row's rule starts.
  const spanOf: (RuleSpan | undefined)[] = [];
  for (const span of table.rules) for (let n = span.from; n <= span.to; n++) spanOf[n - 1] = span;
  // A row's code starts each run of lines its rules wrote.
  const firstOfRow = new Set<number>();
  let focusLine: number | undefined;
  for (const span of table.rules) {
    if (span.mappingId === undefined) continue;
    if (spanOf[span.from - 2]?.mappingId !== span.mappingId) firstOfRow.add(span.from);
    if (span.mappingId === highlighted && focusLine === undefined) focusLine = span.from;
  }
  const missing =
    focus !== undefined && focusedTable === undefined
      ? t("fml.noRules", { code: codes.get(focus.mappingId) ?? focus.mappingId })
      : undefined;

  return (
    <Box>
      <Group justify="space-between" mb="xs">
        {tables.length > 1 ? (
          <SegmentedControl
            aria-label={t("fml.table")}
            size="xs"
            value={table.source}
            onChange={(value) => {
              setChosen(value);
              setChoiceNonce(focus?.nonce);
            }}
            data={tables.map((t) => ({ value: t.source, label: `${t.source}.map` }))}
          />
        ) : (
          <Text size="sm" ff="monospace">{`${table.source}.map`}</Text>
        )}
        <Text size="xs" c="dimmed">
          {t("fml.readOnly")}
        </Text>
      </Group>
      {missing !== undefined && (
        <Text size="sm" c="dimmed" mb="xs">
          {missing}
        </Text>
      )}
      <Paper
        withBorder
        component="pre"
        aria-label={t("fml.label", { table: table.source })}
        m={0}
        p="xs"
        style={{ overflow: "auto", maxHeight: "70vh", fontSize: 12, lineHeight: 1.5 }}
      >
        {lines.map((line, index) => {
          const number = index + 1;
          const span = spanOf[index];
          const mine = span?.mappingId !== undefined && span.mappingId === highlighted;
          const code = span?.mappingId === undefined ? undefined : codes.get(span.mappingId);
          return (
            <div
              key={number}
              ref={number === focusLine ? firstLine : undefined}
              data-line={number}
              data-row={span?.mappingId}
              data-highlighted={mine ? "true" : undefined}
              style={{
                display: "flex",
                background: mine ? "var(--mantine-color-yellow-1)" : undefined,
              }}
            >
              <span
                aria-hidden
                style={{
                  width: 44,
                  flexShrink: 0,
                  textAlign: "right",
                  paddingRight: 8,
                  color: "var(--mantine-color-gray-5)",
                  userSelect: "none",
                }}
              >
                {number}
              </span>
              <span style={{ width: 64, flexShrink: 0 }}>
                {code !== undefined && span?.mappingId !== undefined && firstOfRow.has(number) && (
                  <UnstyledButton
                    fz={11}
                    ff="monospace"
                    c="blue.7"
                    aria-label={t("fml.goToRow", { code })}
                    onClick={() => {
                      if (span.mappingId !== undefined) onGoToRow(span.mappingId);
                    }}
                  >
                    {code}
                  </UnstyledButton>
                )}
              </span>
              <code style={{ whiteSpace: "pre" }}>
                {highlight(line).map((token, i) => (
                  <Fragment key={i}>
                    {COLORS[token.kind] === undefined ? (
                      token.text
                    ) : (
                      <span
                        style={{
                          color: COLORS[token.kind],
                          fontStyle: token.kind === "comment" ? "italic" : undefined,
                        }}
                      >
                        {token.text}
                      </span>
                    )}
                  </Fragment>
                ))}
              </code>
            </div>
          );
        })}
      </Paper>
    </Box>
  );
}
