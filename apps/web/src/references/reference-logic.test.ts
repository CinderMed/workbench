import { type Instance, type MappingRow, type ProjectFile, applyChanges } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import metastra from "../../../../fixtures/fml-examples/metastra/project.json";
import mimic from "../../../../fixtures/fml-examples/mimic-iv-demo/project.json";
import motu from "../../../../fixtures/fml-examples/motu/project.json";
import { syntheticDefinitions } from "../validation/synthetic-definitions";
import { loadContextElements, loadTargets } from "./load-targets";
import {
  type ContextElements,
  type ReferenceDraft,
  autoReferences,
  determined,
  referenceCheck,
  referenceRow,
  resolution,
  usableRelations,
} from "./reference-logic";

const clone = (p: unknown) => structuredClone(p) as ProjectFile;
const role = (p: ProjectFile, id: string): Instance => {
  const found = p.instances.find((i) => i.id === id);
  if (found === undefined) throw new Error(`no role ${id}`);
  return found;
};
const isAuto = (m: MappingRow) => m.transform.kind === "reference" && m.transform.auto === true;
const shape = (m: MappingRow) => ({
  instanceId: m.instanceId,
  path: m.path,
  transform: m.transform,
});

let n = 0;
const newId = () => `map_new_${String((n += 1))}`;
const found = () => ({ ...syntheticDefinitions({ withReferences: true }) });

describe("context elements (F2)", () => {
  it("finds subject and encounter from the definitions, never guessing", async () => {
    const defs = found();
    expect(await loadContextElements(defs, { resourceType: "Observation" })).toEqual({
      patient: "subject",
      encounter: "encounter",
    });
    expect(await loadContextElements(defs, { resourceType: "Encounter" })).toEqual({
      patient: "subject",
    });
    expect(await loadContextElements(defs, { resourceType: "Patient" })).toEqual({});
    expect(await loadContextElements(defs, { resourceType: "Basic" })).toBeUndefined();
  });

  it("gives the resource types a Reference element allows", async () => {
    const targets = await loadTargets(found(), { resourceType: "Procedure" }, "reasonReference");
    expect(targets?.resourceTypes).toEqual(["Condition", "Observation"]);
    expect(await loadTargets(found(), { resourceType: "Procedure" }, "status")).toBeUndefined();
  });
});

describe("resolution (F3)", () => {
  it("points a per-visit role to the Encounter of the same visit", () => {
    const p = clone(metastra);
    const encounter = role(p, "ins_encounter0");
    expect(resolution(p, role(p, "ins_obs0"), encounter)).toEqual({ ok: true });
    expect(resolution(p, encounter, role(p, "ins_patient0"))).toEqual({ ok: true });
  });

  it("refuses a role made once per patient pointing to one of the patient's visits", () => {
    const p = clone(metastra);
    // Condition[1] gets its id from patient_id only: its rows have several encounters.
    expect(resolution(p, role(p, "ins_cond1"), role(p, "ins_encounter0"))).toEqual({
      ok: false,
      issue: "notDetermined",
    });
  });

  it("refuses a per-row role whose id does not hold the target's id columns", () => {
    // MIMIC-IV lab events are identified by labevent_id: the relation reaches the admission, but
    // the Observation's id does not say which admission it belongs to. A row written by hand may
    // still point there (the editor warns); an automatic one is not made.
    const p = clone(mimic);
    const lab = role(p, "ins_obs0");
    const relation = usableRelations(p, lab, role(p, "ins_encounter0"))[0];
    expect(relation?.id).toBe("rel_lab_admissions");
    expect(determined(lab, role(p, "ins_encounter0"), relation)).toBe(false);
    expect(resolution(p, lab, role(p, "ins_encounter0"))).toEqual({
      ok: false,
      issue: "notDetermined",
    });
  });

  it("goes through the only relation that provides the target's id columns", () => {
    const p = clone(motu);
    const fall = role(p, "ins_ae0");
    expect(resolution(p, fall, role(p, "ins_patient0"))).toEqual({
      ok: true,
      via: "rel_fall_patient",
    });
    expect(resolution(p, fall, role(p, "ins_encounter0"))).toEqual({
      ok: true,
      via: "rel_fall_stay",
    });
    const noRelations = { ...p, sourceRelations: [] };
    expect(resolution(noRelations, fall, role(p, "ins_patient0"))).toEqual({
      ok: false,
      issue: "noRelation",
    });
    const twice = {
      ...p,
      sourceRelations: [
        ...(p.sourceRelations ?? []),
        { ...(p.sourceRelations ?? [])[1], id: "rel_fall_patient_2" } as NonNullable<
          ProjectFile["sourceRelations"]
        >[number],
      ],
    };
    expect(resolution(twice, fall, role(p, "ins_patient0"))).toEqual({
      ok: false,
      issue: "severalRelations",
    });
  });

  it("needs an id rule on both roles", () => {
    const p = clone(metastra);
    const bare = { ...role(p, "ins_obs0") };
    delete bare.idRule;
    expect(resolution(p, bare, role(p, "ins_patient0"))).toEqual({ ok: false, issue: "noIdRule" });
  });
});

describe("automatic references (F2)", () => {
  /** Metastra without its contexts and automatic rows. */
  const bare = (): ProjectFile => {
    const p = clone(metastra);
    return {
      ...p,
      instances: p.instances.map((i) => {
        const copy = { ...i };
        delete copy.context;
        return copy;
      }),
      mappings: p.mappings.filter((m) => !isAuto(m)),
    };
  };

  async function elementsOf(r: Instance): Promise<ContextElements> {
    return (await loadContextElements(found(), r)) ?? {};
  }

  it("rebuilds the automatic references of Metastra from the roles' context", async () => {
    let p = bare();
    const skipped: unknown[] = [];
    for (const target of clone(metastra).instances) {
      const before = role(p, target.id);
      const after = {
        ...before,
        ...(target.context === undefined ? {} : { context: target.context }),
      };
      const auto = autoReferences(p, before, after, await elementsOf(after), newId, new Map());
      skipped.push(...auto.skipped.map((s) => `${after.id}.${s.slot}: ${s.issue}`));
      const result = applyChanges(p, [
        { op: "update", kind: "instance", id: after.id, value: after },
        ...auto.changes,
      ]);
      if (!result.ok) throw new Error(JSON.stringify(result));
      p = result.project;
    }
    const sort = (rows: ReturnType<typeof shape>[]) =>
      [...rows].sort((a, b) =>
        `${a.instanceId}${a.path}`.localeCompare(`${b.instanceId}${b.path}`),
      );
    expect(sort(p.mappings.filter(isAuto).map(shape))).toEqual(
      sort(clone(metastra).mappings.filter(isAuto).map(shape)),
    );
    expect(skipped).toEqual(["ins_cond1.encounter: notDetermined"]);
  });

  it("moves an automatic row to a new target, keeping its id and code", async () => {
    const p = clone(metastra);
    const obs = role(p, "ins_obs0");
    const other: Instance = { ...role(p, "ins_patient0"), id: "ins_patient9", index: 9 };
    const withOther = { ...p, instances: [...p.instances, other] };
    const after = { ...obs, context: { ...obs.context, patientInstanceId: "ins_patient9" } };
    const auto = autoReferences(withOther, obs, after, await elementsOf(obs), newId, new Map());
    expect(auto.changes).toEqual([
      {
        op: "update",
        kind: "mapping",
        id: "map_0008",
        value: {
          ...p.mappings.find((m) => m.id === "map_0008"),
          transform: { kind: "reference", targetInstanceId: "ins_patient9", auto: true },
        },
      },
    ]);
  });

  it("removes the automatic row when the context goes, and leaves other slots alone", async () => {
    const p = clone(metastra);
    const obs = role(p, "ins_obs0");
    const after: Instance = { ...obs, context: { patientInstanceId: "ins_patient0" } };
    const versions = new Map([["mapping/map_0009", "v3"]]);
    const auto = autoReferences(p, obs, after, await elementsOf(obs), newId, versions);
    expect(auto.changes).toEqual([
      { op: "delete", kind: "mapping", id: "map_0009", readVersion: "v3" },
    ]);
  });

  it("never touches rows written by hand, and says why a reference was not made", async () => {
    const p = clone(metastra);
    const proc = role(p, "ins_proc0");
    const manual: MappingRow = {
      id: "map_manual",
      code: "R-900",
      instanceId: proc.id,
      path: "encounter",
      transform: { kind: "reference", targetInstanceId: "ins_encounter0" },
    };
    const withManual = { ...p, mappings: [...p.mappings, manual] };
    const after = { ...proc, context: { ...proc.context, encounterInstanceId: "ins_encounter0" } };
    const auto = autoReferences(withManual, proc, after, await elementsOf(proc), newId, new Map());
    expect(auto).toEqual({ changes: [], skipped: [{ slot: "encounter", issue: "written" }] });

    const patient = role(p, "ins_patient0");
    const self = { ...patient, context: { patientInstanceId: "ins_patient0" } };
    const none = autoReferences(p, patient, self, await elementsOf(patient), newId, new Map());
    expect(none).toEqual({ changes: [], skipped: [{ slot: "patient", issue: "noElement" }] });
  });

  it("numbers new rows after the project's last code", async () => {
    const p = bare();
    const obs = role(p, "ins_obs0");
    const after: Instance = {
      ...obs,
      context: { patientInstanceId: "ins_patient0", encounterInstanceId: "ins_encounter0" },
    };
    const auto = autoReferences(p, obs, after, await elementsOf(obs), newId, new Map());
    const codes = auto.changes.map((c) =>
      c.op === "create" && c.kind === "mapping" ? c.value.code : "",
    );
    const last = Math.max(...p.mappings.map((m) => Number(m.code.slice(2))));
    expect(codes).toEqual([
      `R-${String(last + 1).padStart(3, "0")}`,
      `R-${String(last + 2).padStart(3, "0")}`,
    ]);
  });
});

describe("reference rows written by hand (F1)", () => {
  const draft = (change: Partial<ReferenceDraft> = {}): ReferenceDraft => ({
    roleId: "ins_ae0",
    path: "encounter",
    targetId: "ins_encounter0",
    via: "rel_fall_stay",
    ...change,
  });

  it("accepts the MOTU reference from a fall to its stay", () => {
    expect(referenceCheck(clone(motu), draft(), undefined)).toEqual({
      errors: [],
      notDetermined: false,
    });
  });

  it("needs a relation that leads to the target's table and provides its id", () => {
    const p = clone(motu);
    expect(referenceCheck(p, draft({ via: "" }), undefined).errors).toEqual(["viaRequired"]);
    expect(referenceCheck(p, draft({ via: "rel_stay_patient" }), undefined).errors).toEqual([
      "viaMismatch",
    ]);
    // Fall → MotuPatient pairs AnonymousID only: the stay's id also needs AdmissionDate.
    const short = {
      ...p,
      sourceRelations: (p.sourceRelations ?? []).map((r) =>
        r.id === "rel_fall_stay"
          ? {
              ...r,
              from: { ...r.from, columnIds: ["col_f_id"] },
              to: { ...r.to, columnIds: ["col_s_id"] },
            }
          : r,
      ) as ProjectFile["sourceRelations"],
    };
    expect(referenceCheck(short as ProjectFile, draft(), undefined).errors).toEqual([
      "notReachable",
    ]);
  });

  it("checks the target type when the definitions know the element", () => {
    const p = clone(motu);
    const encounterOnly = { any: false, resourceTypes: ["Encounter"], profiles: [], unknown: [] };
    expect(referenceCheck(p, draft(), encounterOnly).errors).toEqual([]);
    expect(
      referenceCheck(p, draft({ targetId: "ins_patient0", via: "rel_fall_patient" }), encounterOnly)
        .errors,
    ).toEqual(["targetType"]);
  });

  it("asks for the role, element and target, and refuses a role pointing to itself", () => {
    const p = clone(motu);
    expect(
      referenceCheck(p, { roleId: "", path: " ", targetId: "", via: "" }, undefined).errors,
    ).toEqual(["roleRequired", "pathRequired", "targetRequired"]);
    expect(referenceCheck(p, draft({ targetId: "ins_ae0", via: "" }), undefined).errors).toEqual([
      "targetSelf",
    ]);
  });

  it("warns, without blocking, when one resource could point to several targets (F3)", () => {
    const p = clone(metastra);
    const check = referenceCheck(
      p,
      { roleId: "ins_cond1", path: "encounter", targetId: "ins_encounter0", via: "" },
      undefined,
    );
    expect(check).toEqual({ errors: [], notDetermined: true });
  });

  it("writes the row without a column and without the automatic mark", () => {
    const row: MappingRow = {
      id: "map_x",
      code: "R-050",
      instanceId: "ins_ae0",
      columnId: "col_f_id",
      path: "x",
      transform: { kind: "reference", targetInstanceId: "ins_patient0", auto: true },
    };
    expect(referenceRow(row, draft({ path: " encounter " }))).toEqual({
      id: "map_x",
      code: "R-050",
      instanceId: "ins_ae0",
      path: "encounter",
      transform: { kind: "reference", targetInstanceId: "ins_encounter0", via: "rel_fall_stay" },
    });
  });
});
