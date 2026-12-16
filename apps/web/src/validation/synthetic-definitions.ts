/**
 * Tests only: a tiny R4 definition index (Patient with `active` and `name`, Observation with its
 * repeating `component` and `value[x]`, HumanName, CodeableConcept, Coding and a few primitives) built with
 * `@cindermed/fhir-defs`, served through an in-memory `fetch`, as the dev server serves
 * `cindermed fhir-index` output. Enough to show the boolean on Patient.name and a named slice.
 */
import { FhirDefinitions, type IndexFetch, buildIndex } from "@cindermed/fhir-defs";
import type { ProjectFile } from "@cindermed/model";

const FHIR = "http://hl7.org/fhir/StructureDefinition/";

function sd(name: string, kind: string, elements: Record<string, Record<string, unknown>>) {
  return {
    resourceType: "StructureDefinition",
    id: name,
    url: `${FHIR}${name}`,
    name,
    type: name,
    kind,
    abstract: false,
    derivation: "specialization",
    snapshot: {
      element: Object.entries(elements).map(([path, fields]) => ({
        id: path,
        path,
        min: 0,
        max: "1",
        ...fields,
      })),
    },
  };
}

/** A profile of Patient in a package of its own, for the profile choice of a role (C1). */
const patientProfile = {
  ...sd("Patient", "resource", {
    Patient: {},
    "Patient.active": { type: [{ code: "boolean" }] },
    "Patient.name": { min: 1, max: "*", type: [{ code: "HumanName" }] },
  }),
  id: "example-patient",
  url: "http://example.org/fhir/StructureDefinition/example-patient",
  name: "ExamplePatient",
  derivation: "constraint",
  baseDefinition: `${FHIR}Patient`,
};

const ref = (...types: string[]) => ({
  type: [{ code: "Reference", targetProfile: types.map((t) => `${FHIR}${t}`) }],
});

/** `withReferences`: Encounter, Condition, Procedure and the references between them (F1–F3). */
function referenceResources() {
  return [
    sd("Reference", "complex-type", {
      Reference: {},
      "Reference.reference": { type: [{ code: "string" }] },
    }),
    sd("Encounter", "resource", {
      Encounter: {},
      "Encounter.status": { min: 1, type: [{ code: "code" }] },
      "Encounter.subject": ref("Patient"),
      "Encounter.partOf": ref("Encounter"),
    }),
    sd("Condition", "resource", {
      Condition: {},
      "Condition.code": { type: [{ code: "CodeableConcept" }] },
      "Condition.subject": { min: 1, ...ref("Patient") },
      "Condition.encounter": ref("Encounter"),
    }),
    sd("Procedure", "resource", {
      Procedure: {},
      "Procedure.status": { min: 1, type: [{ code: "code" }] },
      "Procedure.subject": { min: 1, ...ref("Patient") },
      "Procedure.encounter": ref("Encounter"),
      "Procedure.reasonReference": { max: "*", ...ref("Condition", "Observation") },
    }),
  ];
}

/**
 * `withProfile`: also a package `example.ig#1.0.0` with a Patient profile. `withReferences`: also
 * Encounter, Condition and Procedure, and Observation's `subject`, `encounter` and `hasMember`.
 */
export function syntheticDefinitions(
  options: { readonly withProfile?: boolean; readonly withReferences?: boolean } = {},
): {
  defs: FhirDefinitions;
  fetch: IndexFetch;
} {
  const built = buildIndex("4.0.1", [
    {
      id: "hl7.fhir.r4.core",
      version: "4.0.1",
      fhirVersions: ["4.0.1"],
      resources: [
        { ...sd("Resource", "resource", { Resource: {} }), abstract: true, derivation: undefined },
        ...["string", "boolean", "code", "uri", "integer", "decimal"].map((p) =>
          sd(p, "primitive-type", { [p]: {} }),
        ),
        sd("HumanName", "complex-type", {
          HumanName: {},
          "HumanName.family": { type: [{ code: "string" }] },
          "HumanName.text": { type: [{ code: "string" }] },
        }),
        sd("Coding", "complex-type", {
          Coding: {},
          "Coding.system": { type: [{ code: "uri" }] },
          "Coding.code": { type: [{ code: "code" }] },
          "Coding.display": { type: [{ code: "string" }] },
        }),
        sd("CodeableConcept", "complex-type", {
          CodeableConcept: {},
          "CodeableConcept.coding": { max: "*", type: [{ code: "Coding" }] },
          "CodeableConcept.text": { type: [{ code: "string" }] },
        }),
        sd("Observation", "resource", {
          Observation: {},
          "Observation.status": { min: 1, type: [{ code: "code" }] },
          "Observation.code": { min: 1, type: [{ code: "CodeableConcept" }] },
          "Observation.component": { max: "*", type: [{ code: "BackboneElement" }] },
          "Observation.component.code": { min: 1, type: [{ code: "CodeableConcept" }] },
          "Observation.component.value[x]": {
            type: [{ code: "integer" }, { code: "string" }],
          },
          "Observation.value[x]": {
            type: [{ code: "string" }, { code: "integer" }, { code: "CodeableConcept" }],
          },
          ...(options.withReferences === true
            ? {
                "Observation.subject": ref("Patient", "Group"),
                "Observation.encounter": ref("Encounter"),
                "Observation.hasMember": { max: "*", ...ref("Observation") },
              }
            : {}),
        }),
        sd("Patient", "resource", {
          Patient: {},
          "Patient.active": { type: [{ code: "boolean" }] },
          "Patient.name": { max: "*", type: [{ code: "HumanName" }] },
          "Patient.contact": { max: "*", type: [{ code: "BackboneElement" }] },
          "Patient.contact.name": { type: [{ code: "HumanName" }] },
          "Patient.contact.relationship": { max: "*", type: [{ code: "string" }] },
        }),
        ...(options.withReferences === true ? referenceResources() : []),
      ],
    },
    ...(options.withProfile === true
      ? [
          {
            id: "example.ig",
            version: "1.0.0",
            fhirVersions: ["4.0.1"],
            resources: [patientProfile],
          },
        ]
      : []),
  ]);
  if (!built.ok) throw new Error(JSON.stringify(built.issues));
  const files = new Map([["index.json", built.value.manifestText], ...built.value.files]);
  const fetch: IndexFetch = (file) => {
    const text = files.get(file);
    return text === undefined ? Promise.reject(new Error(`${file}: 404`)) : Promise.resolve(text);
  };
  const opened = FhirDefinitions.open(built.value.manifest);
  if (!opened.ok) throw new Error("index not opened");
  return { defs: opened.value, fetch };
}

/** A patient table: a boolean column copied to Patient.active (fine) and to Patient.name (wrong). */
export function patientProject(): ProjectFile {
  return {
    formatVersion: "1.4.0",
    project: {
      id: "prj_pat001",
      name: "Patients",
      fhirVersion: "4.0.1",
      canonicalBase: "https://cindermed.org/fhir/p",
    },
    sources: [
      {
        id: "src_pat001",
        name: "Patients",
        columns: [{ id: "col_flag01", name: "flag", dataType: "boolean" }],
      },
    ],
    instances: [
      {
        id: "ins_pat001",
        resourceType: "Patient",
        index: 0,
        sourceId: "src_pat001",
        multiplicity: { kind: "perRow" },
      },
    ],
    mappings: [
      {
        id: "map_active",
        code: "R-001",
        columnId: "col_flag01",
        instanceId: "ins_pat001",
        path: "active",
        transform: { kind: "copy" },
      },
      {
        id: "map_name01",
        code: "R-002",
        columnId: "col_flag01",
        instanceId: "ins_pat001",
        path: "name",
        transform: { kind: "copy" },
      },
    ],
    valueMaps: [],
  };
}

/** A pain table: a score (integer) for an Observation with a repeating `component` (D4). */
export function painProject(): ProjectFile {
  return {
    formatVersion: "1.4.0",
    project: {
      id: "prj_pain01",
      name: "Pain",
      fhirVersion: "4.0.1",
      canonicalBase: "https://cindermed.org/fhir/p",
    },
    sources: [
      {
        id: "src_pain01",
        name: "Pain",
        columns: [{ id: "col_nrs001", name: "nrs", dataType: "integer" }],
      },
    ],
    instances: [
      {
        id: "ins_obs001",
        resourceType: "Observation",
        index: 0,
        sourceId: "src_pain01",
        multiplicity: { kind: "perRow" },
      },
    ],
    mappings: [
      {
        id: "map_nrs001",
        code: "R-001",
        columnId: "col_nrs001",
        instanceId: "ins_obs001",
        path: "component",
        transform: { kind: "copy" },
      },
    ],
    valueMaps: [],
  };
}
