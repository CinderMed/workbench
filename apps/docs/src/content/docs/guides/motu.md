---
title: "MOTU: several related tables"
description: Three tables linked by keys, mapped to resources that reference each other across tables.
sidebar:
  order: 2
---

MOTU is a dataset of hospital stays of older patients and of the falls that happened during them (Arcobelli et al., Scientific Data 2024). Its data comes as **several related tables**, linked by keys, as an export of a database would:

| Table          | One row per        | Key                                          |
| -------------- | ------------------ | -------------------------------------------- |
| `MotuPatient`  | patient            | `AnonymousID`                                |
| `HospitalStay` | hospital stay      | `AnonymousID` + `AdmissionDate`              |
| `Fall`         | fall during a stay | `AnonymousID` + `AdmissionDate` + `FallDate` |

This walkthrough maps them to a Patient, an Encounter for each stay and an AdverseEvent for each fall, with references from each resource to the others. The project is `fixtures/fml-examples/motu/project.json` in the repository; the sex values and every data row are invented for the example, and every excerpt below is checked against those files on each change.

Read the [Metastra walkthrough](/workbench/guides/metastra/) first for the steps every project shares: roles, the grid, value maps and the Export page. This page is about what changes with several tables.

## 1. Import the three tables

Create the project, then in **Source** use **Import a data file** once for each CSV file. Each becomes a table, with the types read from its values: the dates are written `dd/MM/yyyy`, so the review proposes a date with that format.

```csv title="fixtures/fml-examples/motu/test-data/HospitalStay.csv"
AnonymousID,AdmissionDate,DischargeDate
1042,03/09/2023,28/10/2023
```

Give each table its **row key** (the table's menu, **Properties**), as in the table above. The key says what one row is, and the resources' ids are made from it.

## 2. Link the tables

A reference from a row of one table to a resource made from another table goes through a **relation**. In **Source**, **Add a relation** asks for the table that points, the table pointed to, and the pairs of columns that link them; the key of the table pointed to is proposed. MOTU has three relations, all many to one:

| Table that points | Table pointed to | Paired columns                                |
| ----------------- | ---------------- | --------------------------------------------- |
| `HospitalStay`    | `MotuPatient`    | `AnonymousID` → `AnonymousID`                 |
| `Fall`            | `MotuPatient`    | `AnonymousID` → `AnonymousID`                 |
| `Fall`            | `HospitalStay`   | `AnonymousID`, `AdmissionDate` → the same two |

The relation from `Fall` to `HospitalStay` pairs both key columns: a patient can have several stays, and only the admission date tells which one the fall belongs to. A relation that does not pair every column of the target's id rule is reported: a reference through it could point to the wrong stay.

## 3. Add the roles

Each role belongs to one table:

| Role                         | Table          | How many                             | Id rule                                               |
| ---------------------------- | -------------- | ------------------------------------ | ----------------------------------------------------- |
| Patient[0] · patient         | `MotuPatient`  | 1 per row                            | `pat` + `AnonymousID`                                 |
| Encounter[0] · hospital stay | `HospitalStay` | 1 per `AnonymousID`, `AdmissionDate` | `enc` + `AnonymousID` + `AdmissionDate`               |
| AdverseEvent[0] · fall       | `Fall`         | 1 per row                            | `fall` + `AnonymousID` + `AdmissionDate` + `FallDate` |

**How many resources** is _1 per group of key columns_ for the Encounter: rows with the same patient and admission date make one stay, even if the file repeats them. The Encounter and the AdverseEvent also have fixed values (`Encounter.status` = `finished`, `Encounter.class` = inpatient, `AdverseEvent.actuality` = `actual` and the event code `Fall`, SNOMED CT `1912002`).

## 4. Map the rows, table by table

The grid shows one table at a time: the table switcher above it chooses which.

| Row   | Table          | Variable        | Role and element              | Transform              |
| ----- | -------------- | --------------- | ----------------------------- | ---------------------- |
| R-001 | `MotuPatient`  | `AnonymousID`   | Patient[0] `identifier.value` | copy                   |
| R-002 | `MotuPatient`  | `Sex`           | Patient[0] `gender`           | value map `sex` (code) |
| R-003 | `MotuPatient`  | `BirthDay`      | Patient[0] `birthDate`        | copy                   |
| R-004 | `HospitalStay` | `AdmissionDate` | Encounter[0] `period.start`   | copy                   |
| R-005 | `HospitalStay` | `DischargeDate` | Encounter[0] `period.end`     | copy                   |
| R-007 | `Fall`         | `FallDate`      | AdverseEvent[0] `date`        | copy                   |

The value map `sex` turns `F` and `M` into the FHIR codes `female` and `male`.

## 5. References across tables

The other three rows are references, and each goes through a relation:

- **R-006**, `Encounter.subject` → Patient[0], through `HospitalStay → MotuPatient`.
- **R-008**, `AdverseEvent.subject` → Patient[0], through `Fall → MotuPatient`.
- **R-009**, `AdverseEvent.encounter` → Encounter[0], through `Fall → HospitalStay`.

`subject` references are made automatically when a role has a **Patient of the context**: with the patient in another table, the automatic reference goes through the relation that leads there. Other references are added in the grid with **Add reference row**, choosing the role, the element and the role it **Points to**; when the target is in another table, the reference editor asks for the **Relation**. The **Reference graph** in the Roles tab draws the roles and the references between them.

A reference across tables works because the target's id is made again from the row that points: the relation gives it the values of the target's key columns, and the id rule does the rest. The Fall row below carries the id of its patient and of its stay, and they are the ids that the other two tables give the Patient and the Encounter:

```json title="fixtures/fml-examples/motu/test-data/Fall.normalized.json"
  "AnonymousID": "1042",
  "AdmissionDate": "2023-09-03",
  "FallDate": "2023-09-17",
  "id_AdverseEvent0": "fall-ec46da53f99387ff973d02bb",
  "id_Patient0": "pat-216da54b5931a6d37cca8e29",
  "id_Encounter0": "enc-5ab30cfc657392220819d49d"
```

```json title="fixtures/fml-examples/motu/test-data/HospitalStay.normalized.json"
  "id_Encounter0": "enc-5ab30cfc657392220819d49d",
  "id_Patient0": "pat-216da54b5931a6d37cca8e29"
```

In the map of `Fall`, the references are plain rules on those ids:

```txt title="fixtures/fml-examples/motu/Fall.map"
  // R-008 reference to Patient[0] in another table (via rel_fall_patient): the resource must already be loaded
  src.id_Patient0 as t -> res.subject as r, r.reference = evaluate(t, 'Patient/' + $this) "R-008";
  // R-009 reference to Encounter[0] in another table (via rel_fall_stay): the resource must already be loaded
  src.id_Encounter0 as t -> res.encounter as r, r.reference = evaluate(t, 'Encounter/' + $this) "R-009";
```

## 6. Export and load in order

The FML package has one map, one logical model and one normalization specification for each table. Its manifest gives the **load order**: a table's Bundles go to the FHIR server after those of the tables it references, so every reference finds its target.

```json title="fixtures/fml-examples/motu/manifest.json"
  "loadOrder": [
    [
      "MotuPatient"
    ],
    [
      "HospitalStay"
    ],
    [
      "Fall"
    ]
  ],
```

The Bundle of the Fall row holds only the AdverseEvent, with references to the Patient and the Encounter that the other two tables create:

```json title="fixtures/fml-examples/motu/test-data/bundle-Fall.json"
      "resourceType" : "AdverseEvent",
      "id" : "fall-ec46da53f99387ff973d02bb",
      "actuality" : "actual",
      "subject" : {
        "reference" : "Patient/pat-216da54b5931a6d37cca8e29"
      },
      "encounter" : {
        "reference" : "Encounter/enc-5ab30cfc657392220819d49d"
      },
      "date" : "2023-09-17"
```

The golden tests run each table's map on its rows, then put the three Bundles together in the load order and validate them as one, with no errors: every reference resolves.

## Invalid values

The normalization is strict: a value that cannot be converted is never guessed. In this row of `Fall`, the identifier has outer spaces, which are removed, and the admission date does not exist:

```csv title="fixtures/fml-examples/motu/test-data/Fall-invalid.csv"
AnonymousID,AdmissionDate,FallDate
" 1042 ",31/02/2023,17/09/2023
```

What happens is the project's choice (`onInvalidValue`). MOTU uses **report-drop**: the value is reported and left out. Without the admission date, the fall's id and its stay cannot be made, so the row creates nothing, and the conversion says why:

```json title="fixtures/fml-examples/motu/test-data/Fall-invalid.normalized.json"
  "AnonymousID": "1042",
  "FallDate": "2023-09-17",
  "id_Patient0": "pat-216da54b5931a6d37cca8e29"
```

With **fail**, the default, the conversion stops at the first invalid value and writes no rows; with **reject-row**, it discards the whole row and reports it.
