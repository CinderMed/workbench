import type { MappingRow, ProjectFile, ValueMap } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import { planFix } from "./type-fix";

const map = (id: string, target: ValueMap["target"]): ValueMap => ({
  id,
  name: id,
  target,
  entries: [{ sourceValue: "1", action: { kind: "absent" } }],
});
const project = (...valueMaps: ValueMap[]) => ({ valueMaps }) as unknown as ProjectFile;
const row: MappingRow = {
  id: "map_1",
  code: "R-001",
  columnId: "col_1",
  instanceId: "ins_1",
  path: "valueString",
  transform: { kind: "copy" },
};

describe("the plan of a type fix (D7, #194)", () => {
  it("applies a conversion at once, and refuses one it does not know", () => {
    expect(planFix(project(), row, { kind: "cast", to: "string" })).toEqual({
      apply: { ...row, transform: { kind: "cast", to: "string" } },
    });
    expect(planFix(project(), row, { kind: "cast", to: "time" })).toEqual({ unknown: true });
  });

  it("uses the only value map of the element's type at once, with repeat for each value", () => {
    const maps = project(map("vm_a", "CodeableConcept"), map("vm_b", "Coding"));
    expect(planFix(maps, row, { kind: "valueMap", target: "CodeableConcept" })).toEqual({
      apply: { ...row, transform: { kind: "valueMap", valueMapId: "vm_a" } },
      valueMapName: "vm_a",
    });
    expect(
      planFix(maps, row, { kind: "valueMap", target: "CodeableConcept", eachValue: true }),
    ).toEqual({
      apply: {
        ...row,
        transform: { kind: "valueMap", valueMapId: "vm_a" },
        repeat: { kind: "eachValue" },
      },
      valueMapName: "vm_a",
    });
  });

  it("opens the editor with no map or several, and for a quantity's unit", () => {
    const two = project(map("vm_a", "CodeableConcept"), map("vm_b", "CodeableConcept"));
    expect(planFix(two, row, { kind: "valueMap", target: "CodeableConcept" })).toEqual({
      open: { kind: "valueMap", mapTarget: "CodeableConcept", eachValue: false },
    });
    expect(planFix(project(), row, { kind: "valueMap", target: "string" })).toEqual({
      open: { kind: "valueMap", mapTarget: "string", eachValue: false },
    });
    expect(planFix(project(), row, { kind: "quantity" })).toEqual({ open: { kind: "quantity" } });
  });
});
