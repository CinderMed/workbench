---
title: "MIMIC-IV: a long table"
description: One row per measurement, with a column that says what was measured, mapped to one Observation per row.
sidebar:
  order: 3
---

In a **long table**, each row is one measurement. One column says what was measured, and other columns hold the value, its unit and its time. Lab results, vital signs and ICU charts often come this way. A wide table has a column for each measurement instead (see [Metastra](/workbench/guides/metastra/)).

This walkthrough uses a small slice of the **MIMIC-IV Clinical Database Demo** (version 2.2): three patients, their hospital admissions and 60 lab events. Its `labevents` table is a long table. Each row becomes one Observation, and the result is compared with the **MIMIC-IV on FHIR** demo, the conversion published by the MIMIC team.

:::note[Licence]
The slice and everything derived from it are de-identified demonstration data from PhysioNet. They are the only real rows in the repository, and are licensed under the Open Database License (ODbL) v1.0, not the repository's licence. The excerpts on this page come from `fixtures/fml-examples/mimic-iv-demo/`, whose `NOTICE.md` and `LICENSE` give the sources and the terms. The dates are shifted into the future, as in MIMIC-IV.
:::

The project is `fixtures/fml-examples/mimic-iv-demo/project.json`. Every excerpt below is checked against the repository's files on each change. Read the [Metastra](/workbench/guides/metastra/) and [MOTU](/workbench/guides/motu/) walkthroughs first: this one builds on both.

## The tables

| Table        | One row per        | Row key       | Links                                               |
| ------------ | ------------------ | ------------- | --------------------------------------------------- |
| `Patients`   | patient            | `subject_id`  |                                                     |
| `Admissions` | hospital admission | `hadm_id`     | `subject_id` → `Patients`                           |
| `Labevents`  | lab result         | `labevent_id` | `subject_id` → `Patients`, `hadm_id` → `Admissions` |

These are three related tables, as in MOTU: each is imported from its CSV file, and the links are relations. What is new is the shape of `Labevents`:

```csv title="fixtures/fml-examples/mimic-iv-demo/test-data/labevents.csv"
labevent_id,subject_id,hadm_id,specimen_id,itemid,order_provider_id,charttime,storetime,value,valuenum,valueuom,ref_range_lower,ref_range_upper,flag,priority,comments
364203,10031404,,22368277,51427,,2113-08-04 13:57:00,2113-08-04 17:03:00,20,20,%,0,0,abnormal,STAT,
```

- `itemid` says **what** was measured: a code of the `d_labitems` table (51222 is hemoglobin, 51427 lymphocytes).
- `valuenum` holds the value when it is a number, `value` holds it as text, and `valueuom` holds its unit.
- `charttime` is **when**, and `ref_range_lower` and `ref_range_upper` are the reference range.
- `hadm_id` is empty when the test was not done during an admission.

The project's `Labevents` table has the 11 columns it uses. The file's other columns (`specimen_id`, `storetime`, `flag`, `priority` and so on) are not part of it.

## 1. Times and their zone

MIMIC-IV writes times without a zone (`2113-08-04 13:57:00`). Inside the workbench every date-time carries its offset, so the zone is declared once, at the border. `Admissions` and `Labevents` declare `America/New_York`, the zone of the hospital. Each time then takes the offset of its date, including daylight saving: `-04:00` in summer and `-05:00` in winter. The column's **Date format** is `yyyy-MM-dd HH:mm:ss`.

## 2. What was measured: a code table and its value map

`itemid` is a categorical column, and its allowed values are the 46 lab items of the slice. A code table like `d_labitems` comes into the project through **Import a data file**, choosing **Code table (allowed values of a column)**:

```csv title="fixtures/fml-examples/mimic-iv-demo/test-data/d_labitems.csv"
itemid,label,fluid,category
52033,Specimen Type,Blood,Blood Gas
50879,Barbiturate Screen,Blood,Chemistry
```

The wizard asks for the code column (`itemid`) and the label column (`label`), and for the column of the project that takes the codes (`Labevents.itemid`). **Also create a draft value map from these codes**, with the code system of the MIMIC-IV on FHIR items, makes the value map `labItems` in the same step: one entry per item, from the item's code to a CodeableConcept with its label as the display. A code table with thousands of rows works the same way.

The row `itemid` → `Observation.code` uses that value map. In the FML, each item becomes one rule:

```txt title="fixtures/fml-examples/mimic-iv-demo/Labevents.map"
  src.itemid as v where ($this = '51222') -> res.code = cc('http://mimic.mit.edu/fhir/mimic/CodeSystem/mimic-d-labitems', '51222', 'Hemoglobin') "R-010-51222";
```

The project keeps MIMIC's own codes, as MIMIC-IV on FHIR does. To map them to LOINC instead, give each entry a LOINC code: **Search codes** in the value map editor finds them when the API has a terminology server.

## 3. One Observation per row

The role Observation[0] · lab event belongs to `Labevents`. It makes one resource per row, with the id rule `lab` + `labevent_id`. Its fixed values are `status` = `final` and the category `laboratory`.

| Row          | Variable                             | Element                                 | Transform                           |
| ------------ | ------------------------------------ | --------------------------------------- | ----------------------------------- |
| R-008, R-009 | (constant), `labevent_id`            | `identifier.system`, `identifier.value` | constant URI, copy                  |
| R-010        | `itemid`                             | `code`                                  | value map `labItems`                |
| R-011        | `valuenum`                           | `valueQuantity`                         | quantity, unit text from `valueuom` |
| R-012        | `value`                              | `valueString`                           | copy                                |
| R-016        | `comments`                           | `valueString`                           | copy                                |
| R-013        | `comments`                           | `note.text`                             | copy                                |
| R-019        | `charttime`                          | `effectiveDateTime`                     | copy                                |
| R-020, R-021 | `ref_range_lower`, `ref_range_upper` | `referenceRange.low`, `.high`           | quantity, unit text from `valueuom` |
| R-014, R-015 | (references)                         | `subject`, `encounter`                  | through the relations               |

Three things are particular to a long table:

- **The value takes the first form that is there.** `value[x]` is one element written by three rows. The number goes to `valueQuantity`. When there is no number, the text from `value` goes to `valueString`. When neither is there, the comment does. The generator writes each choice so it applies only when the ones before it are empty:

```txt title="fixtures/fml-examples/mimic-iv-demo/Labevents.map"
  src where (($this.valuenum.exists()).not()) then {
    src.value as v -> res.value = v "R-012";
  } "R-012-guard";
```

- **The unit is a text in another column.** The **Quantity** transform has three ways to get the unit: **Fixed unit**, **Unit from a column** through a value map (as in Metastra), and **Unit text from a column**. Here it is the last one. `valueuom` holds the unit as MIMIC writes it (`g/dL`, `%`), and it is written with MIMIC's unit code system, as MIMIC-IV on FHIR does. The reference range uses the same unit.
- **A reference only when its key is there.** The `encounter` reference goes through `hadm_id`. When `hadm_id` is empty, the row has no admission, and the Observation gets no `encounter`.

## 4. The result

The hemoglobin row 265198, after normalization: the time has its offset, the numbers are numbers, and the ids are computed. There is no encounter id, because `hadm_id` is empty:

```json title="fixtures/fml-examples/mimic-iv-demo/test-data/labevents.normalized.json"
    "labevent_id": "265198",
    "subject_id": "10022281",
    "itemid": "51222",
    "charttime": "2125-06-17T01:45:00-04:00",
    "value": "12.3",
    "valuenum": 12.3,
    "valueuom": "g/dL",
    "ref_range_lower": 14,
    "ref_range_upper": 18,
    "id_Observation0": "lab-6d1c1a13e0e130b64b7fc1be",
    "id_Patient0": "pat-d36ba945d2c3b023ce8724c6"
```

The Observation the map makes from it:

```json title="fixtures/fml-examples/mimic-iv-demo/test-data/bundle-Labevents.json"
      "code" : {
        "coding" : [{
          "system" : "http://mimic.mit.edu/fhir/mimic/CodeSystem/mimic-d-labitems",
          "code" : "51222",
          "display" : "Hemoglobin"
        }]
      },
      "subject" : {
        "reference" : "Patient/pat-d36ba945d2c3b023ce8724c6"
      },
      "effectiveDateTime" : "2125-06-17T01:45:00-04:00",
      "valueQuantity" : {
        "value" : 12.3,
        "unit" : "g/dL",
        "system" : "http://mimic.mit.edu/fhir/mimic/CodeSystem/mimic-units",
        "code" : "g/dL"
      },
      "referenceRange" : [{
        "low" : {
          "value" : 14,
```

The project uses **fail** for invalid values: the conversion stops at the first value it cannot convert, rather than leaving a lab result out without anyone noticing.

## 5. Compared with MIMIC-IV on FHIR

The golden tests run the three maps on the slice, put the Bundles together in the manifest's load order (`Patients`, `Admissions`, `Labevents`) and validate them with the HL7 engine. A test then compares them with the same resources of the MIMIC-IV on FHIR demo (`mimic-on-fhir/` in the folder) on the fields that matter:

- identifiers;
- status and codes;
- subject and encounter;
- times, with their offsets;
- values with unit, system and code;
- reference ranges, gender and the class of the admission.

Resources are matched by identifier, and references by the source keys. The demo writes a few elements the project does not: its profiles, a synthetic patient name, and elements that come from MIMIC-IV tables outside the slice. The test lists them, each with its reason, and fails on any new difference.
