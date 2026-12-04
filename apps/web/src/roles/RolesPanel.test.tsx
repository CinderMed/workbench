import { MantineProvider } from "@mantine/core";
import { isProjectFile, type ProjectFile } from "@cindermed/model";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it } from "vitest";
import metastraProject from "../../../../fixtures/fml-examples/metastra/project.json";
import { createI18n } from "../i18n";
import { blobAccess } from "../storage/file-access";
import { LocalFileStore } from "../storage/local-file-store";
import type { Loaded } from "../storage/project-store";
import type { BrowserDefinitions } from "../validation/index-fetch";
import { syntheticDefinitions } from "../validation/synthetic-definitions";
import { RolesPanel } from "./RolesPanel";

afterEach(cleanup);

const load = (document: unknown): ProjectFile => {
  const copy = JSON.parse(JSON.stringify(document)) as unknown;
  if (!isProjectFile(copy)) throw new Error("not a project");
  return copy;
};

/** The Metastra project as `cindermed init` leaves it: its table and columns, no roles or rows. */
function initLike(withRowKey: boolean): ProjectFile {
  const project = load(metastraProject);
  const source = { ...project.sources[0] };
  if (!withRowKey) delete source.rowKey;
  return { ...project, sources: [source], instances: [], mappings: [], valueMaps: [] };
}

async function renderPanel(project: ProjectFile, definitions?: () => Promise<BrowserDefinitions>) {
  const store = new LocalFileStore(
    blobAccess({ name: "p.json", text: () => Promise.resolve(JSON.stringify(project)) }),
    // The first id is fixed for the tests that read it; later ones differ.
    (() => {
      let n = 0;
      return () => (n++ === 0 ? "abcdefghij" : `abcdefgh${String(n).padStart(2, "0")}`);
    })(),
  );
  const loaded = await store.load();
  let latest: Loaded = loaded;
  function Harness() {
    const [state, setState] = useState(loaded);
    return (
      <RolesPanel
        project={state.project}
        versions={state.versions}
        store={store}
        onLoaded={(next) => {
          latest = next;
          setState(next);
        }}
        {...(definitions === undefined ? {} : { definitions })}
      />
    );
  }
  render(
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <Harness />
      </MantineProvider>
    </I18nextProvider>,
  );
  return { latest: () => latest };
}

async function fillRole(type: string, label: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Add role" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText(/Resource type/), type);
  await user.type(within(dialog).getByLabelText("Label"), label);
  return { user, dialog };
}

describe("multiplicity, context and creation condition (C2–C4, #28–#30)", () => {
  const fixture = load(metastraProject);
  const fixtureRole = (id: string) => {
    const found = fixture.instances.find((i) => i.id === id);
    if (found === undefined) throw new Error("fixture changed");
    return found;
  };
  /** Metastra with its Patient role only, as after the first role is created. */
  function withPatient(): ProjectFile {
    const project = load(metastraProject);
    return { ...project, instances: [fixtureRole("ins_patient0")], mappings: [], valueMaps: [] };
  }

  it("builds the Metastra visit and osteoporosis roles from the guide", async () => {
    const { latest } = await renderPanel(withPatient());
    // The visit: one Encounter per patient and visit date, created when the date is there.
    const { user, dialog } = await fillRole("Encounter", "first visit");
    expect(within(dialog).getByLabelText<HTMLSelectElement>("Patient of the context").value).toBe(
      "ins_patient0",
    );
    await user.click(within(dialog).getByText("1 per group of key columns"));
    const group = within(dialog).getByRole("group", { name: "Key columns of the group" });
    // The group starts from the table's row key.
    expect(within(group).getByLabelText<HTMLInputElement>("patient_id").checked).toBe(true);
    await user.click(within(group).getByLabelText("encounter_fo"));
    await user.click(within(dialog).getByRole("button", { name: "+ Rule" }));
    await user.selectOptions(within(dialog).getByLabelText("Column of rule 1"), "col_encounter_fo");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(latest().project.instances).toHaveLength(2);
    });
    const visit = fixtureRole("ins_encounter0");
    expect(latest().project.instances[1]).toMatchObject({
      multiplicity: visit.multiplicity,
      context: visit.context,
      createWhen: visit.createWhen,
    });

    // Osteoporosis: created when the answer is one of 1 and -1, in the visit's context.
    const second = await fillRole("Condition", "osteoporosis");
    const index = within(second.dialog).getByLabelText("Index");
    await user.clear(index);
    await user.type(index, "1");
    expect(
      within(second.dialog).getByLabelText<HTMLSelectElement>("Encounter of the context").value,
    ).toBe(latest().project.instances[1]?.id);
    await user.click(within(second.dialog).getByRole("button", { name: "+ Rule" }));
    await user.selectOptions(
      within(second.dialog).getByLabelText("Column of rule 1"),
      "col_osteo_yn",
    );
    await user.selectOptions(within(second.dialog).getByLabelText("Operator of rule 1"), "in");
    await user.click(within(second.dialog).getByRole("button", { name: "Save" }));
    expect(await within(second.dialog).findByText("Give the value.")).toBeTruthy();
    expect(
      within(second.dialog).getByText("Fix the multiplicity and the rules first."),
    ).toBeTruthy();
    const values = within(second.dialog).getByRole("group", { name: "Values of rule 1" });
    await user.click(within(values).getByLabelText("-1"));
    await user.click(within(values).getByLabelText("1"));
    await user.click(within(second.dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(latest().project.instances).toHaveLength(3);
    });
    expect(latest().project.instances[2]).toMatchObject({
      index: 1,
      multiplicity: { kind: "perRow" },
      context: { patientInstanceId: "ins_patient0" },
      createWhen: fixtureRole("ins_cond1").createWhen,
    });
  }, 60_000);

  it("keeps a condition the guide cannot show, until replaced", async () => {
    const project = withPatient();
    const kept = { op: "not" as const, condition: { op: "empty" as const, columnId: "col_hb" } };
    project.instances = [{ ...fixtureRole("ins_patient0"), createWhen: kept }];
    const { latest } = await renderPanel(project);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /^Edit Patient\[0\]/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/beyond the guided editor/)).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Label"), " again");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(latest().project.instances[0]?.label).toBe("patient again");
    });
    expect(latest().project.instances[0]?.createWhen).toEqual(kept);
  });
});

describe("fixed values and id rules (C5, C6, #31, #32)", () => {
  const fixture = load(metastraProject);
  const fixtureRole = (id: string) => {
    const found = fixture.instances.find((i) => i.id === id);
    if (found === undefined) throw new Error("fixture changed");
    return found;
  };

  it("builds the Metastra haemoglobin role's fixed values and id rule", async () => {
    const project = load(metastraProject);
    project.instances = [fixtureRole("ins_patient0"), fixtureRole("ins_encounter0")];
    project.mappings = [];
    project.valueMaps = [];
    const { latest } = await renderPanel(project);
    const { user, dialog } = await fillRole("Observation", "haemoglobin");
    const index = within(dialog).getByLabelText("Index");
    await user.clear(index);
    await user.type(index, "1");

    await user.click(within(dialog).getByRole("button", { name: "+ Fixed value" }));
    const status = within(dialog).getByRole("group", { name: "Fixed value 1" });
    await user.type(within(status).getByLabelText("Element"), "status");
    await user.type(within(status).getByLabelText(/^Value \(code\)/), "final");
    await user.click(within(dialog).getByRole("button", { name: "+ Fixed value" }));
    const code = within(dialog).getByRole("group", { name: "Fixed value 2" });
    await user.type(within(code).getByLabelText("Element"), "code");
    await user.selectOptions(within(code).getByLabelText("Value type"), "CodeableConcept");
    await user.type(within(code).getByLabelText(/^Code system/), "http://snomed.info/sct");
    await user.type(within(code).getByLabelText(/^Code\s*\*?$/), "38082009");
    expect(within(code).getByText("not checked")).toBeTruthy();

    // The id rule: from the default (role name and row key) to the fixture's.
    expect(within(dialog).getByTestId("id-preview").textContent).toBe(
      "Ids: observation1-<24 hex: patient_id> (37 characters)",
    );
    const literal = within(dialog).getByLabelText("Fixed text 1");
    await user.clear(literal);
    await user.type(literal, "obs hb");
    expect(
      within(dialog).getByText(/Fixed text uses only letters, digits, '-' and '.'/),
    ).toBeTruthy();
    await user.clear(literal);
    await user.type(literal, "obs-hb");
    await user.selectOptions(within(dialog).getByLabelText("+ Key column"), "col_encounter_fo");
    expect(within(dialog).getByTestId("id-preview").textContent).toBe(
      "Ids: obs-hb-<24 hex: patient_id + encounter_fo> (31 characters)",
    );
    await user.click(within(dialog).getByText("readable"));
    expect(within(dialog).getByText(/Readable ids carry the data values/)).toBeTruthy();
    await user.click(within(dialog).getByText("hashed"));

    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(latest().project.instances).toHaveLength(3);
    });
    const saved = latest().project.instances[2];
    const hb = fixtureRole("ins_obs1");
    expect(saved?.fixedValues).toEqual(hb.fixedValues);
    expect(saved?.idRule).toEqual({ parts: hb.idRule?.parts });
  }, 60_000);

  it("saves a role's fixed values and id rule back unchanged when not edited", async () => {
    const project = load(metastraProject);
    const { latest } = await renderPanel(project);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /^Edit Encounter\[0\]/ }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Label"), " (FO)");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(latest().project.instances[1]?.label).toBe("first visit (FO)");
    });
    const visit = fixtureRole("ins_encounter0");
    expect(latest().project.instances[1]?.fixedValues).toEqual(visit.fixedValues);
    expect(latest().project.instances[1]?.idRule).toEqual(visit.idRule);
  });
});

describe("RolesPanel", () => {
  it("chooses the type and profile from the FHIR definitions, with a description (C1, #27)", async () => {
    const synthetic = syntheticDefinitions({ withProfile: true });
    const { latest } = await renderPanel(initLike(true), () => Promise.resolve(synthetic));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add role" }));
    const dialog = await screen.findByRole("dialog");
    // The type comes from the list of the project's FHIR version.
    const type = await within(dialog).findByRole("combobox", { name: /Resource type/ });
    expect(within(dialog).getByText("The resource types of FHIR 4.0.1")).toBeTruthy();
    await user.type(type, "Pat");
    await user.click(await within(dialog).findByRole("option", { name: "Patient" }));
    await user.click(within(dialog).getByRole("combobox", { name: /^Profile/ }));
    await user.click(
      await within(dialog).findByRole("option", { name: "ExamplePatient (example.ig#1.0.0)" }),
    );
    await user.type(within(dialog).getByLabelText("Label"), "patient");
    await user.type(within(dialog).getByLabelText("Description"), "One per patient.");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(latest().project.instances).toHaveLength(1);
    });
    expect(latest().project.instances[0]).toMatchObject({
      resourceType: "Patient",
      profile: "http://example.org/fhir/StructureDefinition/example-patient",
      description: "One per patient.",
    });
    const table = screen.getByRole("table", { name: "Roles" });
    expect(within(table).getByText("ExamplePatient")).toBeTruthy();
    expect(within(table).getByText("1 per row")).toBeTruthy();
    expect(within(table).getByText("always")).toBeTruthy();
    expect(within(table).getByText("One per patient.")).toBeTruthy();
  });

  it("refuses a resource type the FHIR version does not have", async () => {
    const synthetic = syntheticDefinitions();
    const { latest } = await renderPanel(initLike(true), () => Promise.resolve(synthetic));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add role" }));
    const dialog = await screen.findByRole("dialog");
    const type = await within(dialog).findByRole("combobox", { name: /Resource type/ });
    await user.type(type, "Patiente");
    expect(await within(dialog).findByText("No resource type with this name")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Choose the resource type.")).toBeTruthy();
    expect(latest().project.instances).toHaveLength(0);
  });

  it("shows each role's type, multiplicity and creation condition, and filters them", async () => {
    await renderPanel(load(metastraProject));
    const table = screen.getByRole("table", { name: "Roles" });
    const visit = within(table).getByText("Encounter[0] · first visit").closest("tr");
    if (visit === null) throw new Error("no row");
    expect(within(visit).getByText("1 per patient_id + encounter_fo")).toBeTruthy();
    expect(within(visit).getAllByRole("cell")[4]?.textContent).toMatch(/encounter_fo/);
    await userEvent.type(screen.getByLabelText("Filter roles"), "osteo");
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getAllByText(/osteoporosis/).length).toBeGreaterThan(0);
  });

  it("creates the first role of a project from cindermed init, with the defaults", async () => {
    const { latest } = await renderPanel(initLike(true));
    expect(screen.getByText("No roles yet: add one to start mapping.")).toBeTruthy();
    const { user, dialog } = await fillRole("Patient", "patient");
    // The default id rule: the role's name, then the hashed row key (C6).
    expect(within(dialog).getByTestId("id-preview").textContent).toBe(
      "Ids: patient0-<24 hex: patient_id> (33 characters)",
    );
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(latest().project.instances).toHaveLength(1);
    });
    expect(latest().project.instances[0]).toEqual({
      id: "ins_abcdefghij",
      resourceType: "Patient",
      index: 0,
      sourceId: "src_firstoverview",
      label: "patient",
      multiplicity: { kind: "perRow" },
      idRule: { parts: [{ literal: "patient0" }, { columnId: "col_patient_id" }] },
    });
    expect(screen.getByRole("table", { name: "Roles" })).toBeTruthy();
    expect(screen.getByText("Patient[0] · patient")).toBeTruthy();
  });

  it("gives the next index of a type, and no id rule without a row key", async () => {
    const project = initLike(false);
    project.instances = [
      {
        id: "ins_obs000",
        resourceType: "Observation",
        index: 0,
        sourceId: project.sources[0].id,
        multiplicity: { kind: "perRow" },
      },
    ];
    const { latest } = await renderPanel(project);
    const { user, dialog } = await fillRole("Observation", "pain");
    expect(within(dialog).getByLabelText<HTMLInputElement>("Index").value).toBe("1");
    expect(within(dialog).getByText(/The table has no row key yet/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(latest().project.instances).toHaveLength(2);
    });
    expect(latest().project.instances[1]).not.toHaveProperty("idRule");
    expect(latest().project.instances[1]?.index).toBe(1);
  });

  it("keeps the form open with the reason when the project refuses the role", async () => {
    const { latest } = await renderPanel(initLike(true));
    const { user, dialog } = await fillRole("patient", "lower case");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText(/resourceType/)).toBeTruthy();
    expect(latest().project.instances).toHaveLength(0);
    expect(within(dialog).getByLabelText<HTMLInputElement>(/Resource type/).value).toBe("patient");
  });

  it("edits a role, and its default id rule follows the new index", async () => {
    const { latest } = await renderPanel(initLike(true));
    const { user, dialog } = await fillRole("Observation", "pain");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(latest().project.instances).toHaveLength(1);
    });
    await user.click(screen.getByRole("button", { name: "Edit Observation[0] · pain" }));
    const edit = await screen.findByRole("dialog");
    const index = within(edit).getByLabelText("Index");
    await user.clear(index);
    await user.type(index, "3");
    await user.clear(within(edit).getByLabelText("Label"));
    await user.click(within(edit).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(latest().project.instances[0]?.index).toBe(3);
    });
    expect(latest().project.instances[0]).not.toHaveProperty("label");
    expect(latest().project.instances[0]?.idRule?.parts[0]).toEqual({ literal: "observation3" });
  });

  it("deletes a role after confirming, even when rows use it", async () => {
    const project = load(metastraProject);
    const role = project.instances[0];
    if (role === undefined) throw new Error("metastra has roles");
    const { latest } = await renderPanel(project);
    const user = userEvent.setup();
    const name =
      role.label === undefined
        ? `${role.resourceType}[${String(role.index)}]`
        : `${role.resourceType}[${String(role.index)}] · ${role.label}`;
    await user.click(screen.getByRole("button", { name: `Delete ${name}` }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/rows? uses? this role: (it|they) will show an error/),
    ).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => {
      expect(latest().project.instances.some((i) => i.id === role.id)).toBe(false);
    });
    expect(latest().project.mappings.some((m) => m.instanceId === role.id)).toBe(true);
  });

  it("lists a role's named slices and deletes one after saying which rows write to it", async () => {
    const { latest } = await renderPanel(load(metastraProject));
    const user = userEvent.setup();
    expect(screen.getByText("component[nrs]")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Delete component\[nrs\] of / }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "1 row writes to this slice: it will show an error until you change its path.",
      ),
    ).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => {
      expect(latest().project.instances.flatMap((i) => i.slices ?? [])).toEqual([]);
    });
    expect(screen.queryByText("component[nrs]")).toBeNull();
    // The role is otherwise unchanged, with no empty slice list.
    const before = load(metastraProject).instances.find((i) => i.slices !== undefined);
    const after = latest().project.instances.find((i) => i.id === before?.id);
    expect(after).not.toHaveProperty("slices");
    expect({ ...after, slices: before?.slices }).toEqual(before);
  });

  it("replaces an index typed over the one proposed, and refuses an empty index", async () => {
    const { latest } = await renderPanel(initLike(true));
    for (const label of ["first", "second"]) {
      const { user, dialog } = await fillRole("Observation", label);
      if (label === "second") {
        const index = within(dialog).getByLabelText<HTMLInputElement>("Index");
        expect(index.value).toBe("1"); // Proposed: the next free index.
        await user.clear(index);
        expect(index.value).toBe(""); // Stays empty, not 0, so typing replaces it.
        await user.click(within(dialog).getByRole("button", { name: "Save" }));
        expect(await within(dialog).findByText("Give the role's index: 0 or more.")).toBeTruthy();
        await user.type(index, "4");
        expect(index.value).toBe("4");
      }
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
    }
    expect(latest().project.instances.map((r) => r.index)).toEqual([0, 4]);
  });
});

describe("automatic references from the context (F2, F3, #34, #35)", () => {
  const fixture = load(metastraProject);
  const fixtureRoles = (...ids: string[]) =>
    ids.map((id) => {
      const found = fixture.instances.find((i) => i.id === id);
      if (found === undefined) throw new Error("fixture changed");
      return found;
    });
  /** Metastra with its Patient and Encounter roles, before any row. */
  const withVisit = (): ProjectFile => ({
    ...load(metastraProject),
    instances: fixtureRoles("ins_patient0", "ins_encounter0"),
    mappings: [],
    valueMaps: [],
  });
  const definitions = () => Promise.resolve(syntheticDefinitions({ withReferences: true }));

  async function newObservation() {
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add role" }));
    const dialog = await screen.findByRole("dialog");
    const type = await within(dialog).findByRole("combobox", { name: /Resource type/ });
    await user.type(type, "Observ");
    await user.click(await within(dialog).findByRole("option", { name: "Observation" }));
    await user.type(within(dialog).getByLabelText("Label"), "axial pain");
    return { user, dialog };
  }

  it("makes subject and, once the id says which visit, encounter", async () => {
    const { latest } = await renderPanel(withVisit(), definitions);
    const { user, dialog } = await newObservation();
    // The context is proposed: the only Patient and the only Encounter.
    expect(await within(dialog).findByText("subject → Patient[0] · patient")).toBeTruthy();
    // The default id (observation0 + patient_id) does not say which visit (F3).
    expect(within(dialog).getByTestId("auto-encounter").textContent).toMatch(
      /encounter: not made, the id of Observation\[0\] · axial pain does not include the id columns of Encounter\[0\]/,
    );
    await user.selectOptions(within(dialog).getByLabelText("+ Key column"), "col_encounter_fo");
    expect(await within(dialog).findByText("encounter → Encounter[0] · first visit")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(latest().project.mappings).toHaveLength(2);
    });
    const observation = latest().project.instances[2];
    expect(latest().project.mappings.map((m) => ({ ...m, id: "" }))).toEqual([
      {
        id: "",
        code: "R-001",
        instanceId: observation?.id,
        path: "subject",
        transform: { kind: "reference", targetInstanceId: "ins_patient0", auto: true },
      },
      {
        id: "",
        code: "R-002",
        instanceId: observation?.id,
        path: "encounter",
        transform: { kind: "reference", targetInstanceId: "ins_encounter0", auto: true },
      },
    ]);

    // Without the encounter in its context, the automatic row goes; subject stays.
    await user.click(screen.getByRole("button", { name: /Edit Observation\[0\]/ }));
    const edit = await screen.findByRole("dialog");
    await user.selectOptions(within(edit).getByLabelText("Encounter of the context"), "");
    await user.click(within(edit).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(latest().project.mappings.map((m) => m.path)).toEqual(["subject"]);
    });
  });

  it("makes no automatic reference without the FHIR definitions, and says so", async () => {
    const { latest } = await renderPanel(withVisit());
    const { user, dialog } = await fillRole("Observation", "axial pain");
    expect(
      await within(dialog).findByText(/Automatic references need the FHIR definitions/),
    ).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(latest().project.instances).toHaveLength(3);
    });
    expect(latest().project.mappings).toEqual([]);
  });
});

describe("reference graph (F5, module 6 subset, #262)", () => {
  it("draws the roles and their references, and opens a role from its node", async () => {
    const user = userEvent.setup();
    await renderPanel(load(metastraProject));
    const graph = screen.getByRole("group", { name: "Reference graph" });
    const nodes = within(graph).getAllByRole("button");
    expect(nodes).toHaveLength(6);
    // The seven references of Metastra are automatic: all dashed.
    expect(graph.querySelectorAll("path[data-auto]")).toHaveLength(7);
    const list = screen.getByRole("list", { name: "References between roles" });
    expect(
      within(list).getByText(
        "Observation[0] · axial pain: encounter points to Encounter[0] · first visit, automatic.",
      ),
    ).toBeTruthy();

    await user.click(
      within(graph).getByRole("button", { name: /^Observation\[1\] · haemoglobin/ }),
    );
    expect(
      await screen.findByRole("dialog", { name: /Observation\[1\] · haemoglobin/ }),
    ).toBeTruthy();
  });

  it("marks a role with no reference in or out, and opens a role with Enter", async () => {
    const user = userEvent.setup();
    const project = load(metastraProject);
    await renderPanel({
      ...project,
      mappings: project.mappings.filter((m) => m.instanceId !== "ins_proc0"),
    });
    const graph = screen.getByRole("group", { name: "Reference graph" });
    const lone = within(graph).getByRole("button", { name: /^Procedure\[0\]/ });
    expect(lone.getAttribute("aria-label")).toMatch(/no role references it/);
    lone.focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("dialog", { name: /Procedure\[0\]/ })).toBeTruthy();
  });

  it("is not drawn without roles", async () => {
    await renderPanel(initLike(true));
    expect(screen.queryByRole("group", { name: "Reference graph" })).toBeNull();
  });
});
