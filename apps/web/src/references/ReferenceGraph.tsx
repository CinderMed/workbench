/**
 * The reference graph of screen 6 (F5, module 6 subset, #262): the roles as boxes, coloured by
 * table, and the references between them as arrows, dashed when automatic. Drawn from the
 * project, so it follows every change in the grid or the roles editor. A node opens its role.
 */
import { Box, Group, ScrollArea, Text, VisuallyHidden } from "@mantine/core";
import type { Instance, ProjectFile } from "@cindermed/model";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { NODE_HEIGHT, NODE_WIDTH, graphLayout } from "./graph-layout";

/** Mantine colours for the tables, in project order. */
const TABLE_COLORS = ["blue", "teal", "grape", "orange", "cyan", "lime", "pink", "indigo"];
const colorOf = (table: number) => TABLE_COLORS[table % TABLE_COLORS.length] ?? "gray";

const key = (role: Instance) => `${role.resourceType}[${String(role.index)}]`;
/** At most `max` characters, with an ellipsis when cut. */
const cut = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;

export interface ReferenceGraphProps {
  readonly project: ProjectFile;
  /** Opens a role in the roles editor. */
  readonly onOpen: (role: Instance) => void;
}

export function ReferenceGraph({ project, onOpen }: ReferenceGraphProps) {
  const { t } = useTranslation();
  const arrow = `${useId().replace(/:/g, "")}-arrow`;
  const layout = graphLayout(project);
  if (layout.nodes.length === 0) return null;
  const tableName = (id: string) => project.sources.find((s) => s.id === id)?.name ?? id;
  const relationText = (id: string | undefined) => {
    const relation = (project.sourceRelations ?? []).find((r) => r.id === id);
    return relation === undefined
      ? undefined
      : t("references.graph.via", {
          from: tableName(relation.from.sourceId),
          to: tableName(relation.to.sourceId),
        });
  };
  const name = (role: Instance) =>
    role.label === undefined ? key(role) : `${key(role)} · ${role.label}`;

  return (
    <Box>
      <Group justify="space-between" mb={4}>
        <Text size="sm" fw={500}>
          {t("references.graph.title")}
        </Text>
        <Group gap="md">
          {project.sources.length > 1 &&
            project.sources.map((s, i) => (
              <Group key={s.id} gap={4}>
                <Box
                  w={12}
                  h={12}
                  style={{
                    borderRadius: 3,
                    background: `var(--mantine-color-${colorOf(i)}-light)`,
                    border: `1px solid var(--mantine-color-${colorOf(i)}-filled)`,
                  }}
                />
                <Text size="xs">{s.name}</Text>
              </Group>
            ))}
          <Text size="xs" c="dimmed">
            {t("references.graph.legend")}
          </Text>
        </Group>
      </Group>
      <ScrollArea type="auto">
        <svg
          role="group"
          aria-label={t("references.graph.title")}
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${String(layout.width)} ${String(layout.height)}`}
          style={{ display: "block", fontFamily: "var(--mantine-font-family)" }}
        >
          <defs>
            <marker
              id={arrow}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--mantine-color-dimmed)" />
            </marker>
          </defs>
          {layout.edges.map((edge) => (
            <g key={edge.row.id} data-testid={`edge-${edge.row.code}`} aria-hidden>
              <path
                d={edge.d}
                fill="none"
                stroke="var(--mantine-color-dimmed)"
                strokeWidth={1.5}
                markerEnd={`url(#${arrow})`}
                {...(edge.auto ? { strokeDasharray: "6 4", "data-auto": "true" } : {})}
              />
              <text
                x={edge.labelX}
                y={edge.labelY}
                textAnchor="middle"
                fontSize={11}
                fill="var(--mantine-color-text)"
                stroke="var(--mantine-color-body)"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {edge.row.path}
              </text>
              {edge.via !== undefined && (
                <text
                  x={edge.labelX}
                  y={edge.labelY + 13}
                  textAnchor="middle"
                  fontSize={10}
                  fill="var(--mantine-color-dimmed)"
                  stroke="var(--mantine-color-body)"
                  strokeWidth={3}
                  paintOrder="stroke"
                >
                  {relationText(edge.via)}
                </text>
              )}
            </g>
          ))}
          {layout.nodes.map((node) => {
            const color = colorOf(node.table);
            const label = t("references.graph.node", {
              role: name(node.role),
              table: tableName(node.role.sourceId),
            });
            return (
              <g
                key={node.role.id}
                role="button"
                tabIndex={0}
                aria-label={node.orphan ? `${label}. ${t("references.graph.orphan")}` : label}
                style={{ cursor: "pointer" }}
                onClick={() => {
                  onOpen(node.role);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  onOpen(node.role);
                }}
              >
                <title>{label}</title>
                <rect
                  x={node.x}
                  y={node.y}
                  width={NODE_WIDTH}
                  height={NODE_HEIGHT}
                  rx={6}
                  fill={`var(--mantine-color-${color}-light)`}
                  stroke={
                    node.orphan
                      ? "var(--mantine-color-orange-filled)"
                      : `var(--mantine-color-${color}-filled)`
                  }
                  strokeWidth={node.orphan ? 2 : 1}
                  {...(node.orphan ? { strokeDasharray: "3 3" } : {})}
                />
                <text
                  x={node.x + 10}
                  y={node.y + 19}
                  fontSize={13}
                  fontWeight={600}
                  fill="var(--mantine-color-text)"
                >
                  {key(node.role)}
                </text>
                <text
                  x={node.x + 10}
                  y={node.y + 36}
                  fontSize={11}
                  fill="var(--mantine-color-dimmed)"
                >
                  {cut(node.role.label ?? tableName(node.role.sourceId), 30)}
                </text>
              </g>
            );
          })}
        </svg>
      </ScrollArea>
      <VisuallyHidden>
        <ul aria-label={t("references.graph.list")}>
          {layout.edges.map((edge) => {
            const via = relationText(edge.via);
            return (
              <li key={edge.row.id}>
                {t(edge.auto ? "references.graph.edgeAuto" : "references.graph.edge", {
                  from: name(edge.from),
                  element: edge.row.path,
                  to: name(edge.to),
                })}
                {via === undefined ? "" : ` ${via}`}
              </li>
            );
          })}
        </ul>
      </VisuallyHidden>
    </Box>
  );
}
