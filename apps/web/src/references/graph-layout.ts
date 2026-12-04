/**
 * The layout of the reference graph (F5, module 6 subset, #262; screen 6): one node per role, one
 * arrow per reference row. Roles are placed in layers, each role after the roles it points to:
 * Patient first, then the Encounter that points to it, then the Observations that point to both.
 * A plain layered layout, computed from the project, so the graph follows every change.
 */
import type { Instance, MappingRow, ProjectFile } from "@cindermed/model";

export const NODE_WIDTH = 200;
export const NODE_HEIGHT = 46;
const GAP_X = 120;
const GAP_Y = 28;
const PAD = 16;
/** How far apart parallel arrows between the same two roles start and end. */
const SPREAD = 10;

export interface GraphNode {
  readonly role: Instance;
  readonly layer: number;
  readonly x: number;
  readonly y: number;
  /** The position of the role's table in the project, for its colour. */
  readonly table: number;
  /** No reference in or out (ROLE_ORPHAN), in a project with two or more roles. */
  readonly orphan: boolean;
}

export interface GraphEdge {
  readonly row: MappingRow;
  readonly from: Instance;
  readonly to: Instance;
  readonly auto: boolean;
  /** The relation id, for a reference to a role of another table. */
  readonly via?: string;
  /** The SVG path of the arrow. */
  readonly d: string;
  /** Where the element's name is written. */
  readonly labelX: number;
  readonly labelY: number;
}

export interface GraphLayout {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  readonly width: number;
  readonly height: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** The point of a cubic Bézier curve at t = 0.5. */
const middle = (p0: Point, p1: Point, p2: Point, p3: Point): Point => ({
  x: 0.125 * p0.x + 0.375 * p1.x + 0.375 * p2.x + 0.125 * p3.x,
  y: 0.125 * p0.y + 0.375 * p1.y + 0.375 * p2.y + 0.125 * p3.y,
});

const curve = (p0: Point, p1: Point, p2: Point, p3: Point) =>
  `M ${String(p0.x)} ${String(p0.y)} C ${String(p1.x)} ${String(p1.y)}, ${String(p2.x)} ${String(p2.y)}, ${String(p3.x)} ${String(p3.y)}`;

/** The reference rows between two roles of the project; a role pointing to itself is left out. */
function references(project: ProjectFile, roles: ReadonlyMap<string, Instance>) {
  return project.mappings.flatMap((row) => {
    if (row.transform.kind !== "reference") return [];
    const from = roles.get(row.instanceId);
    const to = roles.get(row.transform.targetInstanceId);
    if (from === undefined || to === undefined || from.id === to.id) return [];
    return [{ row, from, to, auto: row.transform.auto === true, via: row.transform.via }];
  });
}

/**
 * Each role's layer: one more than the highest layer of the roles it points to, 0 for a role that
 * points to none. A cycle stops growing after as many rounds as there are roles.
 */
function layers(roles: readonly Instance[], links: readonly { from: Instance; to: Instance }[]) {
  const layer = new Map(roles.map((r) => [r.id, 0]));
  for (let rounds = roles.length; rounds > 0; rounds -= 1) {
    let changed = false;
    for (const { from, to } of links) {
      const next = Math.min((layer.get(to.id) ?? 0) + 1, roles.length - 1);
      if (next > (layer.get(from.id) ?? 0)) {
        layer.set(from.id, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return layer;
}

export function graphLayout(project: ProjectFile): GraphLayout {
  const roles = project.instances;
  const byId = new Map(roles.map((r) => [r.id, r]));
  const links = references(project, byId);
  const layer = layers(roles, links);
  const tables = project.sources.map((s) => s.id);
  const linked = new Set(links.flatMap((l) => [l.from.id, l.to.id]));

  const rows = new Map<number, number>();
  const nodes: GraphNode[] = roles.map((role) => {
    const at = layer.get(role.id) ?? 0;
    const row = rows.get(at) ?? 0;
    rows.set(at, row + 1);
    return {
      role,
      layer: at,
      x: PAD + at * (NODE_WIDTH + GAP_X),
      y: PAD + row * (NODE_HEIGHT + GAP_Y),
      table: Math.max(tables.indexOf(role.sourceId), 0),
      orphan: roles.length >= 2 && !linked.has(role.id),
    };
  });
  const nodeOf = new Map(nodes.map((n) => [n.role.id, n]));

  // Parallel arrows between the same two roles are spread apart.
  const pairs = new Map<string, number>();
  const pairKey = (a: string, b: string) => [a, b].sort().join("|");
  for (const l of links) {
    const key = pairKey(l.from.id, l.to.id);
    pairs.set(key, (pairs.get(key) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  const edges: GraphEdge[] = links.map((link) => {
    const key = pairKey(link.from.id, link.to.id);
    const k = seen.get(key) ?? 0;
    seen.set(key, k + 1);
    const offset = (k - ((pairs.get(key) ?? 1) - 1) / 2) * SPREAD;
    const from = nodeOf.get(link.from.id);
    const to = nodeOf.get(link.to.id);
    if (from === undefined || to === undefined) throw new Error("role without node");
    const mid = NODE_HEIGHT / 2 + offset;
    let p0: Point, p1: Point, p2: Point, p3: Point;
    if (from.layer > to.layer) {
      // Leftwards: from the role's left side to the target's right side.
      p0 = { x: from.x, y: from.y + mid };
      p3 = { x: to.x + NODE_WIDTH, y: to.y + mid };
      const bend = (p0.x - p3.x) / 2;
      p1 = { x: p0.x - bend, y: p0.y };
      p2 = { x: p3.x + bend, y: p3.y };
    } else {
      // In a cycle, or within a layer: an arc on the right of both.
      p0 = { x: from.x + NODE_WIDTH, y: from.y + mid };
      p3 = { x: to.x + NODE_WIDTH, y: to.y + mid };
      const out = Math.max(p0.x, p3.x) + GAP_X / 2;
      p1 = { x: out, y: p0.y };
      p2 = { x: out, y: p3.y };
    }
    const label = middle(p0, p1, p2, p3);
    return {
      row: link.row,
      from: link.from,
      to: link.to,
      auto: link.auto,
      ...(link.via === undefined ? {} : { via: link.via }),
      d: curve(p0, p1, p2, p3),
      labelX: label.x,
      labelY: label.y - 4,
    };
  });

  const layerCount = Math.max(0, ...nodes.map((n) => n.layer)) + 1;
  const rowCount = Math.max(0, ...rows.values());
  return {
    nodes,
    edges,
    width: PAD * 2 + layerCount * NODE_WIDTH + (layerCount - 1) * GAP_X + GAP_X / 2,
    height: PAD * 2 + rowCount * NODE_HEIGHT + Math.max(0, rowCount - 1) * GAP_Y,
  };
}
