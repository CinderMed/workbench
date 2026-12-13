import { type ProjectFile, type ValueMap, applyChanges, checkIntegrity } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import metastra from "../../../../fixtures/fml-examples/metastra/project.json";
import mimic from "../../../../fixtures/fml-examples/mimic-iv-demo/project.json";
import {
  type EntryDraft,
  type ValueMapDraft,
  actionsFor,
  columnFit,
  columnValues,
  createValueMap,
  deleteValueMap,
  entryOf,
  freeValueMapName,
  newValueMapDraft,
  setIssues,
  setSummary,
  uncoveredValues,
  unknownValues,
  updateValueMap,
  valueMapCheck,
  valueMapDraft,
  valueMapOf,
  valueMapUses,
  withValues,
} from "./value-map-edit";

const metastraProject = () => structuredClone(metastra) as unknown as ProjectFile;
const mimicProject = () => structuredClone(mimic) as unknown as ProjectFile;
const mapOf = (project: ProjectFile, id: string): ValueMap => {
  const found = project.valueMaps.find((v) => v.id === id);
  if (found === undefined) throw new Error(`no value map ${id}`);
  return found;
};
const columnOf = (project: ProjectFile, id: string) => {
  const found = project.sources.flatMap((s) => s.columns).find((c) => c.id === id);
  if (found === undefined) throw new Error(`no column ${id}`);
  return found;
};
const editEntry = (
  draft: ValueMapDraft,
  i: number,
  change: Partial<EntryDraft>,
): ValueMapDraft => ({
  ...draft,
  entries: draft.entries.map((e, j) => (j === i ? { ...e, ...change } : e)),
});
const versions = new Map<string, string>();
const entryAt = (draft: ValueMapDraft, i: number): EntryDraft => {
  const found = draft.entries[i];
  if (found === undefined) throw new Error(`no entry ${String(i)}`);
  return found;
};

describe("value map drafts", () => {
  it("saves every fixture map back exactly as it was when nothing is edited", () => {
    for (const project of [metastraProject(), mimicProject()]) {
      for (const valueMap of project.valueMaps) {
        const draft = valueMapDraft(valueMap);
        expect(valueMapCheck(project, draft, valueMap.id).issues).toEqual([]);
        expect(valueMapOf(draft, valueMap.id, valueMap)).toEqual(valueMap);
      }
    }
  });

  it("keeps all 46 entries of the MIMIC lab items map, in order", () => {
    const project = mimicProject();
    const labItems = project.valueMaps.find((v) => v.name === "labItems");
    if (labItems === undefined) throw new Error("no labItems map");
    const draft = valueMapDraft(labItems);
    expect(draft.entries).toHaveLength(46);
    const saved = valueMapOf(draft, labItems.id, labItems);
    saved.entries.forEach((entry, i) => {
      expect(entry).toBe(labItems.entries[i]);
    });
  });

  it("marks a coding typed by hand as manual and keeps the untouched ones", () => {
    const project = metastraProject();
    const osteo = mapOf(project, "vm_osteo_status");
    const draft = editEntry(valueMapDraft(osteo), 0, { code: "unconfirmed" });
    const saved = valueMapOf(draft, osteo.id, osteo);
    expect(saved.entries[0].target).toEqual({
      system: "http://terminology.hl7.org/CodeSystem/condition-ver-status",
      code: "unconfirmed",
      verification: { status: "manual" },
    });
    expect(saved.entries[1]).toBe(osteo.entries[1]);
  });

  it("stores values in canonical form", () => {
    const project = metastraProject();
    const gender = mapOf(project, "vm_gender");
    const draft = editEntry(valueMapDraft(gender), 0, {
      sourceValue: "  Female ",
      value: " female ",
      sourceLabel: " ",
    });
    expect(valueMapOf(draft, gender.id, gender).entries[0]).toEqual({
      sourceValue: "Female",
      target: { value: "female" },
      action: { kind: "use" },
    });
  });

  it("drops the target of an entry that skips the role or leaves the element absent", () => {
    const project = metastraProject();
    const pain = mapOf(project, "vm_painlevel");
    const draft = editEntry(valueMapDraft(pain), 0, { action: "absent" });
    expect(valueMapCheck(project, draft, pain.id).issues).toEqual([]);
    expect(valueMapOf(draft, pain.id, pain).entries[0]).toEqual({
      sourceValue: "0",
      sourceLabel: "no pain",
      action: { kind: "absent" },
    });
  });

  it("writes booleans as booleans", () => {
    const draft: ValueMapDraft = {
      name: "yesNo",
      target: "boolean",
      description: "",
      entries: [
        {
          ...entryAt(newValueMapDraft("yesNo", "boolean", ""), 0),
          sourceValue: "S",
          value: "true",
        },
      ],
    };
    expect(entryOf(entryAt(draft, 0), "boolean").target).toEqual({ value: true });
  });

  it("keeps the elements an entry sets when they are not edited", () => {
    const valueMap: ValueMap = {
      id: "vm_x",
      name: "withSet",
      target: "CodeableConcept",
      entries: [
        {
          sourceValue: "1",
          action: {
            kind: "setElement",
            set: [{ path: "status", value: { type: "code", value: "final" } }],
          },
        },
      ],
    };
    const draft = editEntry(valueMapDraft(valueMap), 0, { sourceLabel: "one" });
    expect(valueMapOf(draft, valueMap.id, valueMap).entries[0].action).toBe(
      valueMap.entries[0].action,
    );
  });
});

describe("value actions (E6)", () => {
  const element = (path: string, code: string): EntryDraft["set"][number] => ({
    path,
    valueType: "code",
    value: { system: "", code: "", display: "", value: code },
  });

  it("sets other elements instead of a code", () => {
    const project = metastraProject();
    const pain = mapOf(project, "vm_painlevel");
    let draft = editEntry(valueMapDraft(pain), 4, { action: "setElement" });
    expect(valueMapCheck(project, draft, pain.id).entries[4]).toBe("setMissing");

    draft = editEntry(draft, 4, { set: [element("status", "cancelled")] });
    expect(valueMapCheck(project, draft, pain.id).issues).toEqual([]);
    const saved = valueMapOf(draft, pain.id, pain);
    expect(saved.entries[4]).toEqual({
      sourceValue: "-1",
      sourceLabel: pain.entries[4]?.sourceLabel,
      action: {
        kind: "setElement",
        set: [{ path: "status", value: { type: "code", value: "cancelled" } }],
      },
    });
    expect(setSummary(entryAt(draft, 4).set)).toBe("status = cancelled");

    // Saved and opened again, nothing edited: the same entry.
    const again = valueMapDraft(saved);
    expect(entryAt(again, 4).set).toHaveLength(1);
    expect(valueMapOf(again, pain.id, saved).entries[4]).toBe(saved.entries[4]);

    const afterSave = applyChanges(project, [updateValueMap(saved, versions)]);
    if (!afterSave.ok) throw new Error("not saved");
    expect(checkIntegrity(afterSave.project).filter((r) => r.severity === "error")).toEqual([]);
  });

  it("also sets elements with the code, and drops them when the action needs none", () => {
    const project = metastraProject();
    const pain = mapOf(project, "vm_painlevel");
    const draft = editEntry(valueMapDraft(pain), 0, { set: [element("status", "preliminary")] });
    expect(valueMapOf(draft, pain.id, pain).entries[0].action).toEqual({
      kind: "use",
      also: [{ path: "status", value: { type: "code", value: "preliminary" } }],
    });
    expect(entryOf(entryAt(draft, 0), "CodeableConcept").target).toBe(pain.entries[0].target);

    const absent = editEntry(draft, 0, { action: "absent" });
    expect(valueMapOf(absent, pain.id, pain).entries[0].action).toEqual({ kind: "absent" });
  });

  it("reports the elements that cannot be set", () => {
    const project = metastraProject();
    const pain = mapOf(project, "vm_painlevel");
    const sets = [
      element("", "x"),
      element("status", "final"),
      element("status", "final"),
      element("code.text", "x"),
      element("component[nrs]", "x"),
      { ...element("priority", ""), valueType: "code" },
    ];
    expect(setIssues(sets)).toEqual([
      "pathMissing",
      undefined,
      "pathRepeated",
      "notTopLevel",
      "notTopLevel",
      "valueRequired",
    ]);
    const draft = editEntry(valueMapDraft(pain), 0, { set: [element("code.text", "x")] });
    expect(valueMapCheck(project, draft, pain.id).entries[0]).toBe("setInvalid");
  });

  it("does not offer setting elements from a unit", () => {
    expect(actionsFor("CodeableConcept")).toEqual(["use", "skipInstance", "setElement", "absent"]);
    expect(actionsFor("Quantity.unit")).toEqual(["use", "skipInstance", "absent"]);
    expect(actionsFor("Quantity.unit", "setElement")).toContain("setElement");
  });
});

describe("value map checks", () => {
  it("reports the name, the entries and their first issue", () => {
    const project = metastraProject();
    const draft: ValueMapDraft = {
      name: "PainLevel",
      target: "CodeableConcept",
      description: "",
      entries: [],
    };
    expect(valueMapCheck(project, draft).issues).toEqual(["nameInvalid", "noEntries"]);
    expect(valueMapCheck(project, { ...draft, name: "painlevel" }).issues).toEqual([
      "nameTaken",
      "noEntries",
    ]);
    expect(
      valueMapCheck(project, valueMapDraft(mapOf(project, "vm_painlevel")), "vm_painlevel").issues,
    ).toEqual([]);

    const pain = valueMapDraft(mapOf(project, "vm_painlevel"));
    const broken: ValueMapDraft = {
      ...pain,
      entries: [
        { ...entryAt(pain, 0), sourceValue: " " },
        { ...entryAt(pain, 1), sourceValue: "0" },
        { ...entryAt(pain, 2), sourceValue: "0 " },
        { ...entryAt(pain, 3), system: "" },
        { ...entryAt(pain, 4), action: "use", system: "snomed" },
      ],
    };
    const check = valueMapCheck(project, broken, "vm_painlevel");
    expect(check.issues).toEqual(["entriesInvalid"]);
    expect(check.entries).toEqual([
      "sourceValueMissing",
      undefined,
      "sourceValueRepeated",
      "systemMissing",
      "systemInvalid",
    ]);
    expect(
      valueMapCheck(project, editEntry(pain, 0, { code: " " }), "vm_painlevel").entries[0],
    ).toBe("codeMissing");
  });

  it("checks plain values against the target", () => {
    const project = metastraProject();
    const gender = valueMapDraft(mapOf(project, "vm_gender"));
    expect(valueMapCheck(project, editEntry(gender, 0, { value: "" })).entries[0]).toBe(
      "valueMissing",
    );
    const yesNo: ValueMapDraft = { ...gender, name: "yesNo", target: "boolean" };
    expect(valueMapCheck(project, editEntry(yesNo, 0, { value: "yes" })).entries[0]).toBe(
      "booleanInvalid",
    );
    expect(valueMapCheck(project, editEntry(yesNo, 0, { value: "true" })).entries[0]).toBe(
      undefined,
    );
  });
});

describe("value map coverage", () => {
  it("finds the rows and columns that use a map", () => {
    const project = metastraProject();
    const uses = valueMapUses(project, "vm_hb_unit");
    expect(uses.map((u) => [u.row.code, u.column?.name])).toEqual([
      ["R-010", "obs_bloodt_hb_spec"],
    ]);
    expect(valueMapUses(project, "vm_none")).toEqual([]);
  });

  it("lists the allowed values without an entry and the entries outside them", () => {
    const project = metastraProject();
    const uses = valueMapUses(project, "vm_spine_level");
    const spine = valueMapDraft(mapOf(project, "vm_spine_level"));
    expect(uncoveredValues(uses, spine)).toEqual([]);
    expect(unknownValues(uses, spine)).toEqual([false, false, false, false]);

    const fewer: ValueMapDraft = {
      ...spine,
      entries: [...spine.entries.slice(1), { ...entryAt(spine, 0), key: "x", sourceValue: "99" }],
    };
    const uncovered = uncoveredValues(uses, fewer);
    expect(uncovered.map((v) => v.code)).toEqual(["1"]);
    expect(unknownValues(uses, fewer)).toEqual([false, false, false, true]);

    let n = 0;
    const completed = withValues(fewer, uncovered, () => `n${String(n++)}`);
    expect(completed.entries.at(-1)).toMatchObject({ key: "n0", sourceValue: "1", action: "use" });
    expect(uncoveredValues(uses, completed)).toEqual([]);
  });

  it("proposes the entries of a new map from a column's allowed values", () => {
    const project = metastraProject();
    const column = columnOf(project, "col_osteo_yn");
    expect(columnValues(column).map((v) => v.code)).toEqual(["1", "0", "-1"]);
    const draft = newValueMapDraft("osteoYn", "CodeableConcept", "", column);
    expect(draft.entries.map((e) => [e.sourceValue, e.action])).toEqual([
      ["1", "use"],
      ["0", "use"],
      ["-1", "use"],
    ]);
    expect(newValueMapDraft("empty", "code", "").entries).toHaveLength(1);
  });
});

describe("shared maps (E5)", () => {
  it("tells how a map fits a column", () => {
    const project = metastraProject();
    const osteo = columnOf(project, "col_osteo_yn");
    expect(columnFit(mapOf(project, "vm_osteo_status"), osteo)).toEqual({
      missing: [],
      unknown: 0,
    });
    expect(columnFit(mapOf(project, "vm_painlevel"), osteo)).toEqual({ missing: [], unknown: 2 });
    expect(columnFit(mapOf(project, "vm_gender"), osteo)).toEqual({
      missing: ["1", "0", "-1"],
      unknown: 2,
    });
    const free = { ...osteo };
    delete free.allowedValues;
    expect(columnFit(mapOf(project, "vm_gender"), free)).toBeUndefined();
  });

  it("proposes a name no other map has", () => {
    const project = metastraProject();
    expect(freeValueMapName(project, "pain level")).toBe("painLevelCodes");
    const taken = {
      ...project,
      valueMaps: [
        ...project.valueMaps,
        { ...mapOf(project, "vm_gender"), id: "vm_a", name: "painLevelCodes" },
        { ...mapOf(project, "vm_gender"), id: "vm_b", name: "PainLevelCodes2" },
      ],
    };
    expect(freeValueMapName(taken, "pain level")).toBe("painLevelCodes3");
  });
});

describe("value map changes", () => {
  it("creates, updates and deletes a map, and the project stays valid", () => {
    const project = metastraProject();
    const column = columnOf(project, "col_osteo_yn");
    let draft = newValueMapDraft("osteoYesNo", "code", "Osteoporosis yes or no.", column);
    draft = {
      ...draft,
      entries: draft.entries.map((e, i) => ({ ...e, value: ["yes", "no", "unknown"][i] ?? "" })),
    };
    expect(valueMapCheck(project, draft).issues).toEqual([]);
    const created = valueMapOf(draft, "vm_new");
    expect(created.provenance).toEqual({ kind: "user" });

    const afterCreate = applyChanges(project, [createValueMap(created)]);
    if (!afterCreate.ok) throw new Error("not created");
    expect(checkIntegrity(afterCreate.project).filter((r) => r.severity === "error")).toEqual([]);

    const renamed = { ...created, name: "osteoYn" };
    const afterUpdate = applyChanges(afterCreate.project, [updateValueMap(renamed, versions)]);
    if (!afterUpdate.ok) throw new Error("not updated");
    expect(mapOf(afterUpdate.project, "vm_new").name).toBe("osteoYn");

    const afterDelete = applyChanges(afterUpdate.project, [deleteValueMap(renamed, versions)]);
    if (!afterDelete.ok) throw new Error("not deleted");
    expect(afterDelete.project.valueMaps.map((v) => v.id)).not.toContain("vm_new");
  });
});
