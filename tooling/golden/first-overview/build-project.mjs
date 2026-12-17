// Builds fixtures/fml-examples/metastra-full/project.json (#278): the complete FirstOverview form of
// the Metastra data dictionary, its 100 variables each mapped, excluded or not mappable.
//
// Input: the table the dictionary import builds (.tmp/first-overview/source.json, written by
// apps/web/src/import/first-overview-fixture.test.ts) and the 11-variable Metastra example
// (fixtures/fml-examples/metastra/project.json), whose roles, value maps and rows are kept as they
// are. The decisions below are the mapping of every other variable; the FHIR targets and codes
// come from the dictionary's Resource, Field and code columns unless a decision says otherwise.
// Used only in dedicated fixtures PRs. Needs packages/model built.
//
// Usage: pnpm --filter @cindermed/web exec vitest run src/import/first-overview-fixture.test.ts
//        node tooling/golden/first-overview/build-project.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../..");
const { serializeProject, validateProject } = await import(
  join(root, "packages/model/dist/index.js")
);
const imported = JSON.parse(readFileSync(join(root, ".tmp/first-overview/source.json"), "utf8"));
const metastra = JSON.parse(
  readFileSync(join(root, "fixtures/fml-examples/metastra/project.json"), "utf8"),
);

const SCT = "http://snomed.info/sct";
const LOINC = "http://loinc.org";
const UCUM = "http://unitsofmeasure.org";
const OBS_CATEGORY = "http://terminology.hl7.org/CodeSystem/observation-category";
const manual = { status: "manual" };
const col = (name) => `col_${name}`;
const AUTHOR = "CinderMed fixture";
const DECIDED = "2026-12-17T09:00:00Z";

// --- Columns: as imported, with ids from their names and a few documented additions ------------

const sectionIds = new Map(
  imported.sections.map((s, i) => [s.id, `sec_${String(i + 1).padStart(2, "0")}`]),
);
/** What the fixture adds to an imported column (never a change of what the import gives). */
const COLUMN_ADDITIONS = {
  encounter_fo: { dateFormat: "dd/MM/yyyy" },
  encounter_proc_surg: { dateFormat: "dd/MM/yyyy" },
  patient_birthdate: { dateFormat: "dd/MM/yyyy" },
  // The dictionary: "kg (if unknown write NA)", "cm (if unknown write NA)".
  obs_pt_weight: { missingValues: ["NA"] },
  obs_pt_height: { missingValues: ["NA"] },
  // "calculated value if all the items are present, otherwise NA".
  quest_charlson_globscore: { missingValues: ["NA"] },
};
/** The only type change: the Karnofsky score's answers are its numbers (100, 90, … 0). */
const TYPE_EDITS = { quest_kps: "integer" };

/** Variables not mapped, with why: `excluded` (no data to map) or `notMappable`. */
const NOT_MAPPED = {
  record_id: ["excluded", "Assigned by REDCap; the patient is identified by patient_id."],
  charlson_calculated: [
    "excluded",
    "A question that only opens the next ones in the form: no clinical data of its own.",
  ],
  charlson_value: [
    "notMappable",
    "The dictionary gives no code for the Charlson Comorbidity Index: an Observation needs one.",
  ],
  ...Object.fromEntries(
    [
      "mci",
      "chf",
      "pvd",
      "cva",
      "dementia",
      "copd",
      "ctd",
      "pud",
      "liverd",
      "diabm",
      "hemiplegia",
      "ckd",
      "solidtumor",
      "leukemia",
      "lymphoma",
      "aids",
    ].map((item) => [
      `quest_charlson_${item}`,
      [
        "notMappable",
        "A Charlson questionnaire item: the dictionary maps it to a QuestionnaireResponse, which needs the Charlson Questionnaire, not in the project's packages.",
      ],
    ]),
  ),
  quest_charlson_globscore: [
    "notMappable",
    "The questionnaire's global score, calculated from its items: see the Charlson items.",
  ],
  dexa_intervals: [
    "notMappable",
    "The T-score ranges have no codes in the dictionary ('Identificare un codice per ogni risposta').",
  ],
  obs_pain_type: [
    "excluded",
    "Which pain assessments follow: no clinical data of its own (the dictionary: 'Da non mappare').",
  ],
  quest_frankel: [
    "notMappable",
    "The Frankel grades have no codes in the dictionary ('da finire di mappare').",
  ],
  karn: [
    "excluded",
    "Whether the Karnofsky score is exact or estimated opens one of the next questions (the dictionary: 'Da non mappare').",
  ],
  quest_kps_intervals: [
    "notMappable",
    "The estimated Karnofsky classes have no codes, and the dictionary leaves the element open (interpretation or referenceRange).",
  ],
  obs_bloodt_yn: ["excluded", "Whether blood test data follow: no clinical data of its own."],
  med_therapy_yn: [
    "excluded",
    "Whether a therapy follows: the dictionary marks it 'Non mappata'; each drug class is mapped.",
  ],
  primary_tumor: ["excluded", "A heading of the dictionary, without data."],
  bodysite_primtumor_spec: [
    "notMappable",
    "Free text of 'other': FHIR keeps it as the text of the same bodySite, which a separate column cannot reach.",
  ],
  primtumor_subtype: ["notMappable", "The tumor subtypes have no codes in the dictionary."],
  primtumor_subtype_spec: ["notMappable", "Free text of a subtype that is not mappable."],
  primtumor_surgery_yno: [
    "notMappable",
    "The dictionary gives no FHIR element or codes for the curative surgery of the primary tumor.",
  ],
  primtumor_radsys: [
    "notMappable",
    "The dictionary gives no FHIR element or codes for the radiation or systemic therapy.",
  ],
  primtumor_prog_yn: [
    "notMappable",
    "The dictionary gives no FHIR element or codes for the recurrence or progression.",
  ],
  obs_tumormarkers: [
    "notMappable",
    "The tumor markers have no codes in the dictionary, which leaves the element open (evidence.code or evidence.detail).",
  ],
  obs_tumormarkers_spec: ["notMappable", "Free text of a tumor marker that is not mappable."],
  bodysite_metastasis: [
    "notMappable",
    "The metastatic sites have no codes in the dictionary ('To insert metastasis at [bodyPart] code').",
  ],
  bodysite_metastasis_spec: ["notMappable", "Free text of a metastatic site that is not mappable."],
  spine_timing: ["notMappable", "Synchronous or metachronous has no codes in the dictionary."],
};

let comments = 0;
const columns = imported.columns.map((c) => {
  const { sectionId, ...rest } = c;
  const notMapped = NOT_MAPPED[c.name];
  return {
    ...rest,
    id: col(c.name),
    ...(sectionId === undefined ? {} : { sectionId: sectionIds.get(sectionId) }),
    ...(TYPE_EDITS[c.name] === undefined ? {} : { dataType: TYPE_EDITS[c.name] }),
    ...(COLUMN_ADDITIONS[c.name] ?? {}),
    ...(notMapped === undefined
      ? {}
      : {
          review: {
            status: notMapped[0],
            comments: [
              {
                id: `cmt_fo_${String((comments += 1)).padStart(3, "0")}`,
                author: AUTHOR,
                createdAt: DECIDED,
                text: notMapped[1],
              },
            ],
          },
        }),
  };
});
const names = new Set(columns.map((c) => c.name));
for (const name of Object.keys({ ...NOT_MAPPED, ...COLUMN_ADDITIONS, ...TYPE_EDITS }))
  if (!names.has(name)) throw new Error(`no column ${name}`);

// --- The Metastra example's roles, value maps and rows, on these column ids ---------------------

const oldName = new Map(metastra.sources[0].columns.map((c) => [c.id, c.name]));
const remap = (value) =>
  JSON.parse(
    JSON.stringify(value, (key, v) =>
      typeof v === "string" && oldName.has(v) ? col(oldName.get(v)) : v,
    ),
  );
const instances = remap(metastra.instances);
const valueMaps = remap(metastra.valueMaps);
const mappings = remap(metastra.mappings);

// --- Builders -----------------------------------------------------------------------------------

const cc = (system, code, display) => ({
  type: "CodeableConcept",
  coding: { system, code, ...(display === undefined ? {} : { display }), verification: manual },
});
const fixedCode = (path, value) => ({ path, value: { type: "code", value } });
const category = (code, display) => ({
  path: "category",
  value: {
    type: "CodeableConcept",
    coding: { system: OBS_CATEGORY, code, display },
  },
});
const idRule = (literal, ...names) => ({
  parts: [{ literal }, ...names.map((n) => ({ columnId: col(n) }))],
  encoding: "hash",
});
const notEmpty = (name) => ({ op: "notEmpty", columnId: col(name) });
const anyOf = (...conditions) =>
  conditions.length === 1 ? conditions[0] : { op: "or", conditions };

let rowNumber = mappings.length;
function row(instanceId, path, transform, extra = {}) {
  rowNumber += 1;
  const n = String(rowNumber).padStart(3, "0");
  mappings.push({
    id: `map_${n.padStart(4, "0")}`,
    code: `R-${n}`,
    ...(extra.column === undefined ? {} : { columnId: col(extra.column) }),
    instanceId,
    path,
    ...(extra.repeat ? { repeat: { kind: "eachValue" } } : {}),
    transform,
    ...(extra.notes === undefined ? {} : { notes: extra.notes }),
    review: { status: "toReview" },
  });
}
const copy = { kind: "copy" };
const map = (valueMapId) => ({ kind: "valueMap", valueMapId });
const ref = (targetInstanceId) => ({ kind: "reference", targetInstanceId, auto: true });

/** A role of the FirstOverview table, with the patient (and the first visit) as its context. */
function role(id, resourceType, index, label, options) {
  instances.push({
    id,
    resourceType,
    index,
    label,
    ...(options.description === undefined ? {} : { description: options.description }),
    sourceId: "src_firstoverview",
    multiplicity: { kind: "perRow" },
    context: {
      patientInstanceId: "ins_patient0",
      ...(options.encounter ? { encounterInstanceId: "ins_encounter0" } : {}),
    },
    ...(options.createWhen === undefined ? {} : { createWhen: options.createWhen }),
    idRule: options.idRule,
    ...(options.slices === undefined ? {} : { slices: options.slices }),
    fixedValues: options.fixedValues,
    review: { status: "toReview" },
  });
  row(id, "subject", ref("ins_patient0"));
  if (options.encounter && resourceType === "Observation")
    row(id, "encounter", ref("ins_encounter0"));
}

function valueMap(id, name, target, entries, description) {
  valueMaps.push({
    id,
    name,
    ...(description === undefined ? {} : { description }),
    target,
    entries: entries.map(([sourceValue, sourceLabel, targetValue]) => ({
      sourceValue,
      sourceLabel,
      ...(targetValue === undefined || targetValue === null ? {} : { target: targetValue }),
      action: targetValue === null ? { kind: "absent" } : { kind: "use" },
    })),
  });
}
const sct = (code, display) => ({
  system: SCT,
  code,
  ...(display === undefined ? {} : { display }),
  verification: manual,
});
const ucum = (code, display = code) => ({ system: UCUM, code, display });

// --- Patient, first visit, previous spinal surgery ----------------------------------------------

// Every spinal level of the dictionary (the example had four).
const LEVELS = [
  ["C1", "14806007"],
  ["C2", "731673003"],
  ["C3", "731721006"],
  ["C4", "731650006"],
  ["C5", "731670000"],
  ["C6", "731668009"],
  ["C7", "731715007"],
  ["T1", "731692001"],
  ["T2", "731683004"],
  ["T3", "731648003"],
  ["T4", "731700006"],
  ["T5", "731685006"],
  ["T6", "731676006"],
  ["T7", "731689000"],
  ["T8", "731654002"],
  ["T9", "731711003"],
  ["T10", "731652003"],
  ["T11", "731656000"],
  ["T12", "731662005"],
  ["L1", "731695004"],
  ["L2", "731657009"],
  ["L3", "731669001"],
  ["L4", "731655001"],
  ["L5", "731680001"],
];
const spineLevel = valueMaps.find((v) => v.name === "spineLevel");
spineLevel.entries = LEVELS.map(([label, code], i) => ({
  sourceValue: String(i + 1),
  sourceLabel: label,
  target: sct(code),
  action: { kind: "use" },
}));
// The same levels for the spine metastases, coded 1 (T1) to 17 (L5).
valueMap(
  "vm_spinemet_level",
  "spineMetastasisLevel",
  "CodeableConcept",
  LEVELS.slice(7).map(([label, code], i) => [String(i + 1), label, sct(code)]),
  "Thoracic and lumbar levels of the spine metastases (codes as in spineLevel).",
);

// Date of surgery (dictionary: Encounter[1].period, "Linked to Procedure").
row(
  "ins_proc0",
  "performedDateTime",
  { kind: "cast", to: "dateTime", inputFormat: "dd/MM/yyyy" },
  {
    column: "encounter_proc_surg",
    notes:
      "The dictionary puts the date on a second Encounter linked to the Procedure; here it is the Procedure's own date.",
  },
);
valueMap("vm_surgery_reason", "spinalMetastasisReason", "CodeableConcept", [
  ["1", "yes", sct("94602001")],
  ["0", "no", null],
]);
row("ins_proc0", "reasonCode", map("vm_surgery_reason"), { column: "proc_reason_metspinetum" });

// --- Measurements: weight, height, BMI ----------------------------------------------------------

// The dictionary maps weight, height and BMI to Observation components: one body-measurement
// Observation holds them, each component coded with the dictionary's SNOMED code. (As separate
// Observations their codes make the R4 vital-signs profiles apply, whose required UCUM bindings
// the engine cannot check without a terminology server.)
const MEASURES = [
  ["weight", "obs_pt_weight", "27113001", "Body weight", "kg"],
  ["height", "obs_pt_height", "1153637007", "Body height", "cm"],
  ["bmi", "obs_pt_bmi", "60621009", "Body mass index", "kg/m2"],
];
role("ins_obs_measures", "Observation", 3, "body measurements", {
  description: "Weight, height and BMI at the first visit, as components of one Observation.",
  encounter: true,
  createWhen: anyOf(...MEASURES.map(([, name]) => notEmpty(name))),
  idRule: idRule("obs-measures", "patient_id", "encounter_fo"),
  slices: MEASURES.map(([slice, , code, display]) => ({
    id: `slc_${slice}`,
    path: "component",
    name: slice,
    discriminator: [{ path: "code", value: cc(SCT, code, display) }],
  })),
  fixedValues: [
    fixedCode("status", "final"),
    category("vital-signs", "Vital Signs"),
    { path: "code", value: cc(SCT, "248326004", "Body measure") },
  ],
});
for (const [slice, name, , , unit] of MEASURES)
  row(
    "ins_obs_measures",
    `component[${slice}].valueQuantity`,
    { kind: "quantity", unit: ucum(unit) },
    {
      column: name,
    },
  );

// --- Substance use ------------------------------------------------------------------------------

const social = (id, index, label, name, loinc, display, valueMapId, literal) => {
  role(id, "Observation", index, label, {
    encounter: true,
    createWhen: notEmpty(name),
    idRule: idRule(literal, "patient_id", "encounter_fo"),
    fixedValues: [
      fixedCode("status", "final"),
      category("social-history", "Social History"),
      { path: "code", value: cc(LOINC, loinc, display) },
    ],
  });
  row(id, "valueCodeableConcept", map(valueMapId), { column: name });
};
valueMap("vm_smoking", "smokingStatus", "CodeableConcept", [
  ["1", "yes", sct("77176002")],
  ["0", "no", sct("8392000")],
  ["3", "previously", sct("8517006")],
  ["-1", "unknown", sct("160614008")],
]);
valueMap("vm_alcohol", "alcoholUse", "CodeableConcept", [
  ["1", "yes", sct("219006")],
  ["0", "no", sct("105542008")],
  ["3", "occasionally", sct("228276006")],
  ["-1", "unknown", sct("160580001")],
]);
valueMap("vm_drugs", "recreationalDrugUse", "CodeableConcept", [
  ["1", "yes", sct("424848002")],
  ["0", "no", sct("707848009")],
  ["-1", "unknown", sct("182904002")],
]);
social(
  "ins_obs_smoking",
  4,
  "smoking",
  "obs_pt_smoking",
  "72166-2",
  "Tobacco smoking status",
  "vm_smoking",
  "obs-smoking",
);
social(
  "ins_obs_alcohol",
  5,
  "alcohol",
  "obs_pt_alcohol",
  "11331-6",
  "History of Alcohol use",
  "vm_alcohol",
  "obs-alcohol",
);
social(
  "ins_obs_drugs",
  6,
  "recreational drugs",
  "obs_pt_drugs",
  "11343-1",
  "History of Other nonmedical drug use",
  "vm_drugs",
  "obs-drugs",
);

// --- Osteopenia and neurological impairments: like osteoporosis ---------------------------------

const yesUnknownCondition = (id, index, label, name, code, literal) => {
  instances.push({
    id,
    resourceType: "Condition",
    index,
    label,
    description: `${label[0].toUpperCase()}${label.slice(1)}: created if the answer is yes (confirmed) or unknown (unconfirmed); not created if no.`,
    sourceId: "src_firstoverview",
    multiplicity: { kind: "perRow" },
    context: { patientInstanceId: "ins_patient0", encounterInstanceId: "ins_encounter0" },
    createWhen: { op: "in", columnId: col(name), values: ["1", "-1"] },
    idRule: idRule(literal, "patient_id"),
    fixedValues: [{ path: "code", value: cc(SCT, code) }],
    review: { status: "toReview" },
  });
  row(id, "verificationStatus", map("vm_osteo_status"), { column: name });
  row(id, "subject", ref("ins_patient0"));
};
yesUnknownCondition(
  "ins_cond_osteopenia",
  2,
  "osteopenia",
  "cond_osteopenia_yn",
  "312894000",
  "cond-osteopenia",
);
yesUnknownCondition(
  "ins_cond_bladder",
  3,
  "neurological bladder impairment",
  "cond_neurobladder_imp_yn",
  "398064005",
  "cond-neurobladder",
);
yesUnknownCondition(
  "ins_cond_bowel",
  4,
  "neurological bowel impairment",
  "cond_neurobowel_imp_yn",
  "425671009",
  "cond-neurobowel",
);

// --- Pain: VAS on the axial pain, and the referred pain -----------------------------------------

const vasSlice = (id) => ({
  id,
  path: "component",
  name: "vas",
  discriminator: [{ path: "code", value: cc(SCT, "273904000") }],
});
const axial = instances.find((i) => i.id === "ins_obs0");
axial.slices = [...axial.slices, vasSlice("slc_vas")];
row("ins_obs0", "component[vas].valueInteger", copy, { column: "obs_pain_axial_vas" });

role("ins_obs_referred", "Observation", 2, "referred pain", {
  description:
    "Referred pain assessment at the first visit: intensity class, NRS and VAS as components.",
  encounter: true,
  createWhen: {
    op: "and",
    conditions: [
      notEmpty("obs_pain_referred_intervals"),
      { op: "notEquals", columnId: col("obs_pain_referred_intervals"), value: "-1" },
    ],
  },
  idRule: idRule("obs-pain-referred", "patient_id", "encounter_fo"),
  slices: [
    { ...axial.slices.find((s) => s.name === "nrs"), id: "slc_referred_nrs" },
    vasSlice("slc_referred_vas"),
  ],
  fixedValues: [
    fixedCode("status", "final"),
    { path: "code", value: cc(SCT, "6617009", "Referred pain") },
  ],
});
row("ins_obs_referred", "valueCodeableConcept", map("vm_painlevel"), {
  column: "obs_pain_referred_intervals",
});
row("ins_obs_referred", "component[nrs].valueInteger", copy, { column: "obs_pain_referred_nrs" });
row("ins_obs_referred", "component[vas].valueInteger", copy, { column: "obs_pain_referred_vas" });

// --- Karnofsky score and ambulation -------------------------------------------------------------

role("ins_obs_kps", "Observation", 7, "Karnofsky performance status", {
  encounter: true,
  createWhen: notEmpty("quest_kps"),
  idRule: idRule("obs-kps", "patient_id", "encounter_fo"),
  fixedValues: [
    fixedCode("status", "final"),
    category("survey", "Survey"),
    { path: "code", value: cc(SCT, "761869008", "Karnofsky Performance Status score") },
  ],
});
row("ins_obs_kps", "valueInteger", copy, { column: "quest_kps" });

valueMap("vm_ambulation", "ambulation", "CodeableConcept", [
  ["0", "autonomous", sct("165252001")],
  ["1", "with crutches/walker", sct("443663000")],
  ["2", "wheelchair/few steps", sct("129015001")],
  ["3", "bedridden", sct("160685001")],
  ["-1", "unknown", sct("261665006")],
]);
role("ins_obs_ambulation", "Observation", 8, "ambulation", {
  description:
    "Ambulation status. The dictionary says Condition; an answer such as 'autonomous' is a finding, kept as an Observation value.",
  encounter: true,
  createWhen: notEmpty("cond_ambulation"),
  idRule: idRule("obs-ambulation", "patient_id", "encounter_fo"),
  fixedValues: [
    fixedCode("status", "final"),
    category("exam", "Exam"),
    { path: "code", value: cc(SCT, "282097004", "Ability to walk") },
  ],
});
row("ins_obs_ambulation", "valueCodeableConcept", map("vm_ambulation"), {
  column: "cond_ambulation",
});

// --- Blood tests: one Observation each, value and unit ------------------------------------------

valueMap("vm_esr_unit", "esrUnit", "Quantity.unit", [["1", "mm/h", ucum("mm/h")]]);
valueMap("vm_crp_unit", "crpUnit", "Quantity.unit", [
  ["1", "mg/dL", ucum("mg/dL")],
  ["2", "mg/L", ucum("mg/L")],
]);
valueMap("vm_hct_unit", "hctUnit", "Quantity.unit", [
  ["1", "%", ucum("%")],
  ["2", "L/L", ucum("L/L")],
]);
valueMap("vm_wbc_unit", "leukocyteUnit", "Quantity.unit", [
  ["1", "10^9/L", ucum("10*9/L", "10^9/L")],
  ["2", "%", ucum("%")],
  ["3", "G/l", ucum("10*9/L", "G/l")],
]);
valueMap("vm_count_unit", "cellCountUnit", "Quantity.unit", [
  ["1", "10^9/L", ucum("10*9/L", "10^9/L")],
  ["2", "/nL", ucum("/nL")],
  ["3", "G/l", ucum("10*9/L", "G/l")],
]);
valueMap("vm_protein_unit", "proteinUnit", "Quantity.unit", [
  ["1", "g/dL", ucum("g/dL")],
  ["2", "g/L", ucum("g/L")],
]);
valueMap("vm_ldh_unit", "ldhUnit", "Quantity.unit", [
  ["1", "mU/ml", ucum("mU/mL", "mU/ml")],
  ["2", "U/L", ucum("U/L")],
]);
const BLOOD = [
  ["esr", "ESR", "obs_bloodt_esr", "obs_bloodt_esr_spec", "365649001", "vm_esr_unit"],
  ["crp", "C-reactive protein", "obs_bloodt_crp", "obs_bloodt_crp_spec", "55235003", "vm_crp_unit"],
  ["hct", "haematocrit", "obs_bloodt_hct", "obs_bloodt_hct_spec", "28317006", "vm_hct_unit"],
  [
    "lymphocytes",
    "lymphocytes",
    "obs_bloodt_lymphocytes",
    "obs_bloodt_lymphocites_spec",
    "709252005",
    "vm_wbc_unit",
  ],
  [
    "monocytes",
    "monocytes",
    "obs_bloodt_monocytes",
    "obs_bloodt_monocytes_spec",
    "165540007",
    "vm_wbc_unit",
  ],
  [
    "platelets",
    "platelets",
    "obs_bloodt_plateletes",
    "obs_bloodt_plateletes_spec",
    "16378004",
    "vm_count_unit",
  ],
  [
    "neutrophils",
    "neutrophils",
    "obs_bloodt_neutrophilis",
    "obs_bloodt_neutrophilis_spec",
    "30630007",
    "vm_count_unit",
  ],
  [
    "albumin",
    "albumin",
    "obs_bloodt_albumin",
    "obs_bloodt_albumin_spec",
    "52454007",
    "vm_protein_unit",
  ],
  [
    "protein",
    "total protein",
    "obs_bloodt_protein",
    "obs_bloodt_protein_spec",
    "304383000",
    "vm_protein_unit",
  ],
  ["ldh", "LDH", "obs_bloodt_ldh", "obs_bloodt_lhd_spec", "11274001", "vm_ldh_unit"],
];
BLOOD.forEach(([key, label, value, unit, code, unitMap], i) => {
  const id = `ins_obs_${key}`;
  role(id, "Observation", 9 + i, label, {
    encounter: true,
    createWhen: notEmpty(value),
    idRule: idRule(`obs-${key}`, "patient_id", "encounter_fo"),
    fixedValues: [
      fixedCode("status", "final"),
      category("laboratory", "Laboratory"),
      { path: "code", value: cc(SCT, code) },
    ],
  });
  row(
    id,
    "valueQuantity",
    { kind: "quantity", unitColumnId: col(unit), unitValueMapId: unitMap },
    {
      column: value,
    },
  );
});

// --- Medical therapy: one MedicationStatement per drug class ------------------------------------

valueMap(
  "vm_medication_status",
  "medicationStatus",
  "code",
  [
    ["1", "yes", { value: "active" }],
    ["2", "previously", { value: "completed" }],
    ["0", "no", { value: "not-taken" }],
    ["-1", "unknown", { value: "unknown" }],
  ],
  "Use of a drug class: yes (for bisphosphonates 'yes - currently'), previously, no, unknown.",
);
const DRUGS = [
  ["corticosteroids", "corticosteroids", "med_corticosteroids", "91521001"],
  ["nsaids", "NSAIDs", "med_nsaids", "16403005"],
  ["narcotic", "narcotic pain medication", "med_narcotic", "302748001"],
  ["epidural", "epidural steroid injection", "med_epiduralsteroidinj", "303611006"],
  ["musclerelaxant", "muscle relaxant", "med_musclerelaxant", "17893001"],
  ["antidepressive", "antidepressants", "med_antidepressive", "372720008"],
  ["neuroleptics", "neuroleptics", "med_neuroleptics", "372482001"],
  ["biphosphonates", "bisphosphonates and bone drugs", "med_biphosphonates", "372907000"],
];
DRUGS.forEach(([key, label, name, code], i) => {
  const id = `ins_med_${key}`;
  role(id, "MedicationStatement", i, label, {
    createWhen: notEmpty(name),
    idRule: idRule(`med-${key}`, "patient_id"),
    fixedValues: [{ path: "medicationCodeableConcept", value: cc(SCT, code) }],
  });
  row(id, "status", map("vm_medication_status"), { column: name });
});
row("ins_med_biphosphonates", "note.text", copy, { column: "med_biphosphonates_spec" });

// --- Primary tumor and spine metastases ---------------------------------------------------------

valueMap("vm_primary_site", "primaryTumorSite", "CodeableConcept", [
  ["1", "breast", sct("254837009")],
  ["2", "lungs", sct("93880001")],
  ["3", "prostate", sct("41216001")],
  ["4", "kidney", sct("363518003")],
  ["5", "myeloma", sct("109989006")],
  ["6", "lymphoma", sct("385388004")],
  ["7", "colorectal", sct("1286877004")],
  ["8", "tyroid", sct("363478007")],
  ["9", "melanoma", sct("372244006")],
  ["10", "ovarian/uterine", sct("363443007")],
  ["11", "liver", sct("93870000")],
  ["12", "bladder", sct("399326009")],
  ["-1", "unknown", null],
  ["-2", "other", null],
]);
role("ins_cond_primary", "Condition", 0, "primary tumor", {
  createWhen: anyOf(notEmpty("bodysite_primtumor"), notEmpty("encounter_tumordiagnosis")),
  idRule: idRule("cond-primary-tumor", "patient_id"),
  fixedValues: [{ path: "code", value: cc(SCT, "363346000", "Malignant neoplastic disease") }],
});
row("ins_cond_primary", "bodySite", map("vm_primary_site"), { column: "bodysite_primtumor" });
row(
  "ins_cond_primary",
  "onsetString",
  { kind: "cast", to: "string" },
  {
    column: "encounter_tumordiagnosis",
    notes: "The year of diagnosis, as text: the column is a number, not a date.",
  },
);

role("ins_cond_spinemet", "Condition", 5, "spine metastasis", {
  createWhen: anyOf(notEmpty("bodysite_spinemet"), notEmpty("encounter_spinediagnosis")),
  idRule: idRule("cond-spine-metastasis", "patient_id"),
  fixedValues: [{ path: "code", value: cc(SCT, "94602001") }],
});
row("ins_cond_spinemet", "bodySite", map("vm_spinemet_level"), {
  column: "bodysite_spinemet",
  repeat: true,
});
row(
  "ins_cond_spinemet",
  "onsetString",
  { kind: "cast", to: "string" },
  {
    column: "encounter_spinediagnosis",
    notes: "The year of diagnosis, as text: the column is a number, not a date.",
  },
);

// --- The project ----------------------------------------------------------------------------------

const project = {
  $schema: "../mapping-project.schema.json",
  formatVersion: metastra.formatVersion,
  project: {
    ...metastra.project,
    id: "prj_metastra_full",
    name: "MetastraFull",
    description:
      "Registry of patients with spinal metastases (REDCap dictionary): the complete FirstOverview form, its 100 variables each mapped, excluded or not mappable (#278).",
    canonicalBase: "http://example.org/fhir/metastra-full",
    createdAt: DECIDED,
    updatedAt: DECIDED,
    output: { ...metastra.project.output, fullUrlBase: "http://example.org/fhir/metastra-full" },
  },
  sources: [
    {
      id: "src_firstoverview",
      name: "FirstOverview",
      description: "First visit of the patient: the complete form of the Metastra data dictionary.",
      rowKey: [col("patient_id")],
      import: { ...imported.import, importedAt: DECIDED },
      sections: imported.sections.map((s) => ({ ...s, id: sectionIds.get(s.id) })),
      columns,
    },
  ],
  instances,
  mappings,
  valueMaps,
};

// Every variable is mapped (used by a row, a unit, a creation condition or an id rule), or
// excluded or not mappable, never both.
const used = new Set();
JSON.stringify({ instances, mappings }, (key, value) => {
  if ((key === "columnId" || key === "unitColumnId") && typeof value === "string") used.add(value);
  return value;
});
for (const column of columns) {
  const notMapped = NOT_MAPPED[column.name] !== undefined;
  if (notMapped === used.has(column.id))
    throw new Error(
      `${column.name}: ${notMapped ? "not mapped but used" : "neither mapped nor excluded"}`,
    );
}

const text = serializeProject(project);
const results = validateProject(JSON.parse(text)).filter((r) => r.severity === "error");
if (results.length > 0) throw new Error(JSON.stringify(results, null, 2));
const dir = join(root, "fixtures/fml-examples/metastra-full");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "project.json"), text);
console.log(
  `wrote metastra-full/project.json: ${columns.length} columns (${used.size} mapped, ${Object.keys(NOT_MAPPED).length} excluded or not mappable), ${instances.length} roles, ${mappings.length} rows, ${valueMaps.length} value maps`,
);
