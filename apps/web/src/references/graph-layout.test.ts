import type { ProjectFile } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import metastra from "../../../../fixtures/fml-examples/metastra/project.json";
import motu from "../../../../fixtures/fml-examples/motu/project.json";
import { NODE_HEIGHT, NODE_WIDTH, graphLayout } from "./graph-layout";

const clone = (p: unknown) => structuredClone(p) as ProjectFile;
const layers = (p: ProjectFile) =>
  Object.fromEntries(graphLayout(p).nodes.map((n) => [n.role.id, n.layer]));

describe("graphLayout", () => {
  it("places each role after the roles it points to (Metastra)", () => {
    expect(layers(clone(metastra))).toEqual({
      ins_patient0: 0,
      ins_encounter0: 1,
      ins_obs0: 2,
      ins_obs1: 2,
      ins_cond1: 1,
      ins_proc0: 1,
    });
  });

  it("draws one arrow per reference, dashed when automatic, with the relation across tables", () => {
    const layout = graphLayout(clone(motu));
    expect(
      layout.edges.map((e) => [e.row.code, e.from.id, e.to.id, e.auto, e.via ?? null]),
    ).toEqual([
      ["R-006", "ins_encounter0", "ins_patient0", true, "rel_stay_patient"],
      ["R-008", "ins_ae0", "ins_patient0", true, "rel_fall_patient"],
      ["R-009", "ins_ae0", "ins_encounter0", false, "rel_fall_stay"],
    ]);
    // Each table has its colour index, in project order.
    expect(layout.nodes.map((n) => n.table)).toEqual([0, 1, 2]);
  });

  it("starts arrows on the left of the role and ends them on the right of the target", () => {
    const layout = graphLayout(clone(motu));
    const node = (id: string) => layout.nodes.find((n) => n.role.id === id);
    const edge = layout.edges.find((e) => e.row.code === "R-006");
    const from = node("ins_encounter0");
    const to = node("ins_patient0");
    if (edge === undefined || from === undefined || to === undefined) throw new Error("missing");
    const [start, end] = [edge.d.split(" C ")[0], edge.d.split(", ").at(-1)];
    expect(start).toBe(`M ${String(from.x)} ${String(from.y + NODE_HEIGHT / 2)}`);
    expect(end).toBe(`${String(to.x + NODE_WIDTH)} ${String(to.y + NODE_HEIGHT / 2)}`);
    // Everything fits in the drawing.
    for (const n of layout.nodes) {
      expect(n.x + NODE_WIDTH).toBeLessThanOrEqual(layout.width);
      expect(n.y + NODE_HEIGHT).toBeLessThanOrEqual(layout.height);
    }
  });

  it("marks the roles with no reference in or out, and only with two roles or more", () => {
    const p = clone(metastra);
    const lone = { ...p, mappings: p.mappings.filter((m) => m.instanceId !== "ins_proc0") };
    expect(
      graphLayout(lone)
        .nodes.filter((n) => n.orphan)
        .map((n) => n.role.id),
    ).toEqual(["ins_proc0"]);
    const one = { ...p, instances: [p.instances[0]], mappings: [] } as ProjectFile;
    expect(graphLayout(one).nodes.map((n) => n.orphan)).toEqual([false]);
  });

  it("spreads parallel arrows and survives a cycle", () => {
    const p = clone(motu);
    // AdverseEvent → Encounter twice, and Patient → AdverseEvent: a cycle.
    p.mappings.push(
      {
        id: "map_x1",
        code: "R-090",
        instanceId: "ins_ae0",
        path: "suspectEntity.instance",
        transform: { kind: "reference", targetInstanceId: "ins_encounter0", via: "rel_fall_stay" },
      },
      {
        id: "map_x2",
        code: "R-091",
        instanceId: "ins_patient0",
        path: "link.other",
        transform: { kind: "reference", targetInstanceId: "ins_ae0" },
      },
    );
    const layout = graphLayout(p);
    const parallel = layout.edges.filter(
      (e) => e.from.id === "ins_ae0" && e.to.id === "ins_encounter0",
    );
    expect(new Set(parallel.map((e) => e.d)).size).toBe(2);
    expect(layout.nodes.every((n) => n.layer < p.instances.length)).toBe(true);
  });

  it("leaves out a role pointing to itself", () => {
    const p = clone(motu);
    p.mappings.push({
      id: "map_self",
      code: "R-092",
      instanceId: "ins_ae0",
      path: "x",
      transform: { kind: "reference", targetInstanceId: "ins_ae0" },
    });
    expect(graphLayout(p).edges.map((e) => e.row.id)).not.toContain("map_self");
  });
});
