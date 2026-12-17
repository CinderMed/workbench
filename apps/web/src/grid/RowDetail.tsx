/**
 * The detail panel of the mapping row active in the grid (screen 3, #239): its column with label
 * and type, role, element, transform, values, status and notes, and, in the signed-in app, its
 * comments. It follows the active cell, from the mouse and the keyboard.
 */
import { Badge, Button, Divider, Paper, Stack, Table, Text } from "@mantine/core";
import type { ProjectFile } from "@cindermed/model";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ROLE_COLOR, STATUS_COLORS } from "../theme";
import { roleName, valuesSummary } from "./rows";

export interface RowDetailProps {
  readonly project: ProjectFile;
  readonly mappingId: string;
  /** The row's comments (the signed-in app); the local mode has none. */
  readonly comments?: ReactNode;
  /** Shows the row's rules in the FML view (G6, the roles that may see it). */
  readonly onShowFml?: () => void;
}

export function RowDetail({ project, mappingId, comments, onShowFml }: RowDetailProps) {
  const { t } = useTranslation();
  const row = project.mappings.find((m) => m.id === mappingId);
  if (row === undefined) return null;
  const column =
    row.columnId === undefined
      ? undefined
      : project.sources.flatMap((s) => s.columns).find((c) => c.id === row.columnId);
  const role = project.instances.find((i) => i.id === row.instanceId);
  const values = valuesSummary(project, row);
  const fields: [string, ReactNode][] = [
    [
      t("grid.column.type"),
      column === undefined
        ? "—"
        : column.allowedValues === undefined
          ? t(`grid.dataType.${column.dataType}`)
          : t("rowDetail.typeWithValues", {
              type: t(`grid.dataType.${column.dataType}`),
              count: column.allowedValues.length,
            }),
    ],
    [
      t("grid.column.role"),
      role === undefined ? (
        t("grid.roleMissing")
      ) : (
        <Text span size="sm" ff="monospace" c={ROLE_COLOR}>
          {roleName(role)}
        </Text>
      ),
    ],
    [
      t("grid.column.element"),
      <Text key="path" span size="sm" ff="monospace">
        {row.path}
      </Text>,
    ],
    [t("grid.column.transform"), t(`grid.transform.${row.transform.kind}`)],
    [
      t("grid.column.values"),
      values.kind === "none" ? "—" : t(`grid.values.${values.kind}`, values),
    ],
  ];
  return (
    <Paper
      component="aside"
      aria-label={t("rowDetail.label", { code: row.code })}
      withBorder
      p="md"
      w={360}
      style={{ flexShrink: 0 }}
    >
      <Stack gap="xs">
        <Text size="sm" c="dimmed">
          {role === undefined ? row.code : `${row.code} · ${role.label ?? role.resourceType}`}
        </Text>
        <Text fw={600} ff="monospace" style={{ overflowWrap: "anywhere" }}>
          {column?.name ?? t("grid.noColumn")}
        </Text>
        {column?.label !== undefined && <Text size="sm">{column.label}</Text>}
        <Table withRowBorders={false} verticalSpacing={4} fz="sm">
          <Table.Tbody>
            {fields.map(([label, value]) => (
              <Table.Tr key={label}>
                <Table.Td c="dimmed" w={110} style={{ verticalAlign: "top" }}>
                  {label}
                </Table.Td>
                <Table.Td style={{ overflowWrap: "anywhere" }}>{value}</Table.Td>
              </Table.Tr>
            ))}
            {row.review !== undefined && (
              <Table.Tr>
                <Table.Td c="dimmed">{t("grid.column.status")}</Table.Td>
                <Table.Td>
                  <Badge color={STATUS_COLORS[row.review.status]} variant="light">
                    {t(`grid.status.${row.review.status}`)}
                  </Badge>
                </Table.Td>
              </Table.Tr>
            )}
          </Table.Tbody>
        </Table>
        {row.notes !== undefined && row.notes !== "" && (
          <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
            {row.notes}
          </Text>
        )}
        {onShowFml !== undefined && (
          <Button
            size="xs"
            variant="subtle"
            onClick={onShowFml}
            style={{ alignSelf: "flex-start" }}
          >
            {t("fml.showRow")}
          </Button>
        )}
        {comments !== undefined && (
          <>
            <Divider />
            {comments}
          </>
        )}
      </Stack>
    </Paper>
  );
}
