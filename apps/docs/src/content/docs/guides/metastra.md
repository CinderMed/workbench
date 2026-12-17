---
title: "Metastra: a wide table"
description: From a REDCap data dictionary to an FML package, on a registry with one row per patient.
sidebar:
  order: 1
---

Metastra is a registry of patients with spinal metastases, collected in REDCap. Its FirstOverview form is a **wide table**: one row per patient at the first visit, one column per variable. This walkthrough maps 11 of its variables to six FHIR R4 resources and exports the FML package that converts each row into a transaction Bundle.

The result of every step is a project file in the repository, `fixtures/fml-examples/metastra/project.json`, and every excerpt on this page is checked against those files on each change. The complete form, with all 100 variables, is in `fixtures/fml-examples/metastra-full/` (see [The complete form](#the-complete-form)).

## What you start from

- The data dictionary, `Dictionary_METASTRA_FHIR_Last.xlsx` (in `fixtures/excel/`): one sheet per form, one row per variable, with its name, label, type, section and allowed values (REDCap codes and labels).
- A data file exported from REDCap, with one column per variable. The data never leaves your computer: the workbench reads only the header and the dictionary. The row below is synthetic, like every row in the examples:

```csv title="fixtures/fml-examples/metastra/test-data/sample-row.csv"
patient_id,encounter_fo,proc_surg_yn,proc_surg_loc,patient_gender,patient_birthdate,cond_osteoporosis_yn,obs_pain_axial_intervals,obs_pain_axial_nrs,obs_bloodt_hb,obs_bloodt_hb_spec
MTS-0003,12/03/2024,1,"8,20",Female,05/07/1956,-1,1,3,11.2,1
```

## 1. Create the project

Sign in (see [Getting started](/workbench/getting-started/)) and choose **New project** on the Projects page. Give it a name, the FHIR version (R4) and a **canonical base**, the start of the URLs of the generated maps and models: here `http://example.org/fhir/metastra`. The form also asks for a first table and its column names; any small table will do, since the next step imports the real one.

## 2. Import the dictionary

Open the project, go to **Source** and choose **Import a data file**:

1. **File.** Choose the workbook and the sheet `FirstOverview`.
2. **Structure.** Choose **Dictionary (one row per variable)** and set the **Header row** to 2: the first row of the sheet only groups the FHIR columns.
3. **Column roles.** The roles of the dictionary's columns are proposed from their headers (variable name, label, type, value code, value label, section). Rows without a variable name are the allowed values of the variable above; rows with only a label are sections.
4. **Review.** The workbench reads 100 variables in 11 sections and lists its warnings, each with its fix: a type rule for each dictionary type (`list, single choice` becomes categorical), the separator of the multiple-choice variables (`1,3,5`), and **Use the label as the code** for values without a code, such as `Female` and `Male`. Names with outer spaces (`quest_kps `) are tidied, and the original stays as the name the data file uses.

**Create the table** makes the table `FirstOverview` from the dictionary, with each variable's type, label, section and allowed values. Two more things belong to the table, in the Source tab:

- Its **row key**, the column that identifies a row: `patient_id` (the table's menu, **Properties**). The resources' ids are made from it.
- The formats of the data file, on each column: the dates are written `dd/MM/yyyy`, and `NA` in the haemoglobin column means no value (**Missing values**).

## 3. Add the roles

A **role** is a FHIR resource made from each row of a table. In **Roles**, **Add role** asks for the resource type (from the list of FHIR 4.0.1), its index and a label, and the table. Metastra has six:

| Role                                   | Created when                                            |
| -------------------------------------- | ------------------------------------------------------- |
| Patient[0] · patient                   | always                                                  |
| Encounter[0] · first visit             | `encounter_fo` is not empty                             |
| Observation[0] · axial pain            | `obs_pain_axial_intervals` is not empty and is not `-1` |
| Observation[1] · haemoglobin           | `obs_bloodt_hb` is not empty                            |
| Condition[1] · osteoporosis            | `cond_osteoporosis_yn` is one of `1`, `-1`              |
| Procedure[0] · previous spinal surgery | `proc_surg_yn` is `1`                                   |

The rest of a role is set in its editor:

- **Create when**: the rules above, on the table's columns.
- **Patient of the context** and **Encounter of the context**: proposed when the role is created. They make the **automatic references**, such as `Observation.subject` to Patient[0] and `Observation.encounter` to Encounter[0], which appear in the grid as reference rows.
- **Fixed values**: the same value in every resource, such as `Encounter.status` = `finished`, `Observation.status` = `final` and the `code` of each Observation and Condition.
- The **id rule**: fixed text and key columns. Patient[0] is `pat` + `patient_id`, hashed, so the same patient always gets the same id and the id says nothing about the patient.

## 4. Map the variables in the grid

The **Grid** has one line per variable, grouped by section. A row is saved once it has a role and an element:

- **Role**: Enter on the cell, choose the role.
- **Element**: Enter opens the path picker on the role's FHIR definition; F2 types the path.
- **Transform**: Enter opens the transform editor. A plain **Copy** needs nothing more; the type of the column must fit the element, and the cell turns red when it does not, with the reason in the details bar.

| Row   | Variable                   | Role and element                             | Transform                                |
| ----- | -------------------------- | -------------------------------------------- | ---------------------------------------- |
| R-001 | `patient_id`               | Patient[0] `identifier.value`                | copy                                     |
| R-002 | `patient_gender`           | Patient[0] `gender`                          | value map `administrativeGender`         |
| R-003 | `patient_birthdate`        | Patient[0] `birthDate`                       | conversion to date, from `dd/MM/yyyy`    |
| R-004 | `encounter_fo`             | Encounter[0] `period.start`                  | conversion to dateTime                   |
| R-006 | `obs_pain_axial_intervals` | Observation[0] `valueCodeableConcept`        | value map `painLevel`                    |
| R-007 | `obs_pain_axial_nrs`       | Observation[0] `component[nrs].valueInteger` | copy, into a named slice                 |
| R-010 | `obs_bloodt_hb`            | Observation[1] `valueQuantity`               | quantity, unit from `obs_bloodt_hb_spec` |
| R-011 | `cond_osteoporosis_yn`     | Condition[1] `verificationStatus`            | value map `osteoStatus`                  |
| R-013 | `proc_surg_loc`            | Procedure[0] `bodySite`                      | value map `spineLevel`, one per value    |

The other rows (R-005, R-008, R-009, R-012, R-014 to R-016) are the automatic references.

Three of them need more than a copy:

- **A named slice.** The pain score goes into a component of the Observation that is told apart by its code. In the path picker, **Name a repetition of** `component` creates the slice `nrs`, with its code (SNOMED CT `1284852002`); the row then writes to `component[nrs].valueInteger`.
- **A quantity.** The haemoglobin value is a number, and its unit is a code in another column (`1` = g/dL, `2` = g/L, `3` = mmol/L). The **Quantity** transform takes the unit from that column, through the value map `hbUnit` that turns each code into a UCUM unit.
- **A multiple choice.** `proc_surg_loc` holds several spinal levels in one cell (`8,20`). **One repetition per selected value** makes one `bodySite` for each.

## 5. Fill in the value maps

A **value map** turns the allowed values of a column into FHIR codes. In **Value maps**, **New value map** asks for a name and a target (CodeableConcept, Coding, code, boolean or a Quantity unit). **Entries from column** starts with one entry for each allowed value of the column. Each entry then gets its code, or an action:

- **Use the code**: the code system, the code and its display.
- **Skip the resource**: the role's resource is not made for this value. `-1` (unknown) in the pain level, and `0` (no) in osteoporosis, skip the resource.
- **Leave out the element**: the value is treated as missing.

**Search codes** looks a code up on the terminology server when the API has one (see [Search codes](/workbench/getting-started/#search-codes)). A code found there is marked as verified; a code typed by hand is marked as entered by hand. Every allowed value of the column needs an entry, with a code or an action: a value map with a gap is an error, so no value is lost silently.

## 6. Review

Every line of the grid has a **Status**: to do, draft, to review, approved, or, for a variable that is not mapped, **Excluded** or **Not mappable**, with a comment that says why. Reviewers comment on a row, a cell, a role or a value map in the **Comments** tab, and approve the rows. The statuses and comments are part of the project file, so the reasons stay with the mapping.

## 7. Export

**Export** checks the project on the server with the same rules as `cindermed validate`, against the FHIR definitions of the project's version and packages. Errors block the FML package; each finding links to the row, the role or the value map it is about.

**Verify FML** generates the map of every table and checks it against the official FML grammar. The **FML view** then shows the map, read only, with each rule linked to the row of the grid it comes from. This is the start of the map of FirstOverview: one Bundle entry per role, created only when its condition holds, with the id the normalization computed.

```txt title="fixtures/fml-examples/metastra/FirstOverview.map"
group FirstOverview(source src : FirstOverviewRow, target bundle : Bundle) {
  src -> bundle.type = 'transaction' "bundle-type";
  // Patient[0] · patient — always
  src where ($this.id_Patient0.exists()) -> bundle.entry as e, e.resource = create('Patient') as res, e.request as req then {
```

Each row becomes a rule named after its code, so a rule leads back to its row. The value map of the pain level becomes one rule per value:

```txt title="fixtures/fml-examples/metastra/FirstOverview.map"
  src.obs_pain_axial_intervals as v where ($this = '1') -> res.value = cc('http://snomed.info/sct', '62482003', 'Low') "R-006-1";
  src.obs_pain_axial_intervals as v where ($this = '2') -> res.value = cc('http://loinc.org', 'LA6751-7', 'Moderate') "R-006-2";
```

**Download FML package** writes a zip with, for each table:

- the map, in FML (`FirstOverview.map`) and as a StructureMap (`StructureMap-FirstOverview.json`);
- the logical model of a row (`StructureDefinition-FirstOverviewRow.json`);
- the normalization specification (`normalization-FirstOverview.json`): how to read the data file and turn each value into its canonical form;
- one ConceptMap for each value map, and a manifest that lists every file with its checksum.

The same page downloads the mapping table (CSV or Excel), with the findings of each line, and the project file. From the command line, `pnpm cindermed export project.json --out metastra.zip` writes the same package (see the [CLI reference](/workbench/reference/cli/)).

## 8. Run it

The package runs in two steps. The normalization reads the data file and writes each row in canonical form: dates in ISO format, numbers as numbers, the multiple choice as a list, and the resources' ids:

```json title="fixtures/fml-examples/metastra/test-data/sample-row.normalized.json"
  "patient_id": "MTS-0003",
  "encounter_fo": "2024-03-12",
  "proc_surg_loc": [
  "obs_pain_axial_nrs": 3,
  "id_Patient0": "pat-262fcad357d433b08c501ec1",
```

A FHIR mapping engine, such as the HL7 validator, then runs the map on each normalized row. The sample row gives a transaction Bundle with all six resources, the Patient first:

```json title="fixtures/fml-examples/metastra/test-data/expected-bundle.json"
    "resource" : {
      "resourceType" : "Patient",
      "id" : "pat-262fcad357d433b08c501ec1",
      "identifier" : [{
        "value" : "MTS-0003"
      }],
      "gender" : "female",
      "birthDate" : "1956-07-05"
    },
```

The repository's golden tests run these two steps on every change, with the HL7 validator 7.0.5, and validate the Bundles against FHIR R4.

## The complete form

`fixtures/fml-examples/metastra-full/` is the whole FirstOverview form, built the same way from the dictionary: 61 of the 100 variables are mapped to 36 roles, with 20 value maps; the other 39 are **Excluded** (questions that only open the next ones, headings, the REDCap record id) or **Not mappable** (answers the dictionary gives no code for, and the Charlson questionnaire items, which need a questionnaire that is not in the project's packages), each with its reason in a comment. It exports with no errors, and two synthetic rows run through the HL7 engine in the golden tests.
