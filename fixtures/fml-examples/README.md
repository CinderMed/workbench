# CinderMed: model → FML translation examples (verified)

These files are the reference material for modules 1–3 of CinderMed (FHIR Mapping Workbench). They show, on two real
datasets, how a project file is translated into FML and how the result is checked. The scripts in `tools/` are
verification prototypes, not the final generator, which will be written in TypeScript.

## Contents
- `mapping-project.schema.json` — project file schema, format 1.4.0
- `normalization.schema.json` — normalization specification schema (1.2.0): deterministic per-row algorithms
- `manifest.schema.json` — schema of the exported package manifest (1.0.0)
- `generator/` — the generator contract in TypeScript
  - `fml-ast.ts` — types of the syntax tree of the generated FML subset
  - `fml-print.ts` — deterministic printer (reference prototype)
  - `example-hospitalstay.ts` — tree of the MOTU HospitalStay map; printed, it is exactly `motu/HospitalStay.map`
- `metastra/` — 1 table (FirstOverview), 6 roles, 11 variables
- `metastra-full/` — the full FirstOverview (#278): 100 variables imported from the dictionary, 61 mapped to 36 roles,
  39 excluded or not mappable with the reason in their review comment; built by
  `tooling/golden/first-overview/build-project.mjs` from the dictionary import, two synthetic rows (all roles, and
  only the Patient and the Encounter)
- `motu/` — 3 linked tables (MotuPatient, HospitalStay, Fall), references across tables
- `boolean-value-map/` — 1 table (Visit): an Italian yes/no column (`Sì`/`No`) is categorical, with a value map to
  boolean on `Observation.valueBoolean`. `Visit.map` is printed from the syntax tree in
  `packages/fml/src/test-support/boolean-value-map.ts` (not written by hand) and compiled with the HL7 engine
- `element-names/` — 1 table (Visit): a column named `a b` is used in a creation condition. Its element name must
  be accepted by the HL7 FHIRPath parser, which rejects names whose second character is `_` (#134)
- `r5-visit/` — 1 table (Visit), 4 roles, one synthetic row, **FHIR R5** (#78): see "R5 golden case" below
- `concatenation/` — 1 table (Visit), 2 roles, three synthetic rows: the concatenation transform (#98), see
  "Golden case concatenation" below
- `time-zone/` — 1 table (Visit), 2 roles, five synthetic rows in local Italian time: time zones at the border across
  both daylight-saving changes (#107), see "Golden case time-zone" below
- `quote-in-values/` — 1 table (Patient), 1 role, three synthetic rows: values with an apostrophe (#204) in a
  creation condition (`Valle d'Aosta`) and in a value map (`Non l'ha dichiarato` → gender `unknown`), compared in base64 because
  the HL7 engine stores FHIRPath strings without their escapes. Written with `tooling/golden/write-fixture.mjs`
- `type-combinations/` — 1 table (Visit), 10 roles, one synthetic row: every combination of the type-compatibility table
  that the other examples do not cover (copies to code, id, uri, url, canonical, positiveInt, unsignedInt, decimal;
  casts; Quantity, Duration and SimpleQuantity; Coding and CodeableConcept from a code column, #106; constants of
  each type), checked value by value by
  `tests/type-combinations.py` (#153). Written with `tooling/golden/write-fixture.mjs` from `project.json`
  - `project.json` — project file
  - `*.map` — StructureMaps in FML (written by applying the generator rules)
  - `StructureDefinition-*Row.json` — logical model of the normalized row
  - `ConceptMap-*.json` — value maps exported as documentation (the FML does not use them at run time)
  - `normalization-*.json` — normalization specification (dates, lists, missing values, ids)
  - `StructureMap-*.json` — StructureMaps compiled by the HL7 validator
  - `manifest.json` — package manifest: tables, load order, SHA-256 digests
  - `test-data/` — test CSV rows, normalized rows, produced Bundles
- `grammar/mapping.g4` — official FML grammar, HL7/mapping-language-ig commit 8bb04b4 (16 October 2026)
- `tools/` — prototypes used for verification
  - `artifacts.py` — project → logical model, ConceptMaps, normalization specification
  - `manifest.py` — package manifest and load order
  - `normalize.mjs` — CSV row → normalized JSON (Node)
  - `verify-grammar.ts` — parsing with mapping.g4 (antlr-ng + antlr4ng, TypeScript)
  - `java/RunMap.java` — runs a map with the HL7 engine and validates the Bundle
- `tests/` — the full suite plus focused cases: same id from different date formats, invalid values,
  Italian number and boolean formats, FML reserved words, `onInvalidValue: fail` (`fall-fail.json`)

## Reproduce
1. Grammar: `npx antlr-ng -Dlanguage=TypeScript -o tools/gen grammar/mapping.g4`, then
   `npx tsx tools/verify-grammar.ts metastra/*.map motu/*.map`
2. Normalization: `node tools/normalize.mjs metastra/normalization-FirstOverview.json metastra/test-data/sample-row.csv`
3. HL7 engine (validator_cli.jar 7.0.5 from github.com/hapifhir/org.hl7.fhir.core/releases):
   `javac -proc:none -cp validator_cli.jar tools/java/RunMap.java`
   `java -cp validator_cli.jar:tools/java RunMap metastra http://example.org/fhir/metastra/StructureMap/FirstOverview metastra/test-data/sample-row.normalized.json out.json`
   Needs the hl7.fhir.r4.core#4.0.1 package in the ~/.fhir/packages cache (downloaded automatically when online).
4. Generator types: `cd generator && npx tsc -p tsconfig.json`, then `npx tsx example-hospitalstay.ts` prints `motu/HospitalStay.map`.

Full suite: `VALIDATOR=/path/to/validator_cli.jar bash tests/run-all.sh` (12 checks, including negative cases, a row
with an impossible date, the same row stopping the conversion with `onInvalidValue: fail`, and the `Sì`/`No`
rows of `boolean-value-map` producing `valueBoolean` true and false).

## Results (9 November 2026)
- Official grammar: 4/4 maps OK
- HL7 engine: every transform ran
- R4 validation: Metastra full row 0 errors (11 best-practice warnings); negative row 0 errors (creates only Patient);
  MOTU, three Bundles merged, 0 errors; Fall row with an impossible date → no resource (correct)
- Suite: 7 of 7 passed (12 of 12 from 11 November 2026, see below)
- TypeScript: `tsc --strict` with no errors; the HospitalStay map printed from the tree is byte-identical to the file
  and passes every check

Note: these checks ran offline, with a copy of the R4 definitions taken from npm and a few empty auxiliary packages;
use the official packages in production.

## Format update (11 November 2026)
Project schema 1.3.0 and normalization schema 1.1.0 (compatible minor versions): columns may declare
`decimalSeparator`, `project.output.onInvalidValue` (`fail` by default) is written into every normalization
specification, and normalization 1.1.0 adds `onInvalidValue: fail`. Both example projects set
`onInvalidValue: report-drop`, the behaviour they were verified with. The logical models and normalization
specifications were regenerated with the TypeScript generator (`@cindermed/fml`): only `version` and
`formatVersion` changed. The suite passed 8 of 8 with the HL7 validator 7.0.5, and every produced Bundle is
identical to the verified one.

The decimal separator is strict (same day, normalization 1.1.0 not yet released): with `decimalSeparator: ","`
a value containing `.` (`1.234`, `1.234,5`) is invalid, and with `.` a value containing `,` is invalid.
`tools/normalize.mjs` applies it; no example data is affected and the suite gives the same Bundles.

Normalization schema 1.2.0 (compatible minor): the specification lists the allowed values of `categorical` and
`multipleChoice` columns (`allowedValues`), compared after NFC and trim, case-sensitive; a value outside the list
is an invalid value, so `onInvalidValue` applies. The five normalization specifications were regenerated with the
TypeScript generator (only `formatVersion` and `allowedValues` changed) and the manifests carry their new SHA-256.
`tests/fall-fail.json` stays at 1.1.0 on purpose. New check: `boolean-value-map/test-data/visit-si-lowercase.csv`
(`sì`, lower case) stops the conversion with `onInvalidValue: fail`. The suite passed 13 of 13 with the HL7
validator 7.0.5, and every produced Bundle is identical to the verified one.

## Golden case boolean-value-map (11 November 2026)
Booleans written as words are a categorical column with a value map to boolean (project 1.3.0, rule 9). The map
`boolean-value-map/Visit.map` is printed by `@cindermed/fml` from a syntax tree; the logical model and the
normalization specification come from the TypeScript generator. The HL7 validator 7.0.5 compiled the map
(`compile … -version=4.0.1 -tx=n/a -ig=boolean-value-map`, line endings normalized to LF like the other compiled
maps) and ran it on three rows: `Sì` → `valueBoolean: true`, `No` → `valueBoolean: false`, empty answer → no
Observation. All three Bundles validate with 0 errors (best-practice warnings only). Suite: 12 of 12.

## Canonical creation conditions (11 November 2026)
The hand-written `motu/Fall.map` and `metastra/FirstOverview.map` wrapped a role's single creation condition in
parentheses (`$this.id_AdverseEvent0.exists() and ($this.FallDate.exists())`). They are now in the printer's canonical
form, with parentheses only around a nested `and`/`or` (as in `motu/HospitalStay.map`): four conditions changed (Fall
AdverseEvent0; FirstOverview Encounter0, Observation1, Procedure0), nothing else. The HL7 validator 7.0.5 recompiled
`StructureMap-Fall.json` and `StructureMap-FirstOverview.json` from a folder without the old compiled JSON (the engine
otherwise loads the existing StructureMap instead of the `.map`); only the four `condition` strings and the narrative
changed. The manifests carry the new SHA-256. Suite: 13 of 13, every Bundle identical.

## WHATWG decoding (11 November 2026)
`tools/normalize.mjs` decodes the data file with `TextDecoder`, as the TypeScript reference `@cindermed/normalizer`
does (ADR-0010): `iso-8859-1` is read as windows-1252 (0x80 is `€`, not a C1 control character), and UTF-8 drops a
leading byte order mark. The normalization schema describes it under `input.encoding`. No example uses a single-byte
encoding, so no output changes; suite: 13 of 13.

## Metastra automatic references as rows (11 November 2026)
`metastra/FirstOverview.map` has two references for Observation[1] (haemoglobin), `subject` to Patient[0] and
`encounter` to Encounter[0], that had no mapping row in `metastra/project.json`. The generator never infers
references, so the project now has them as rows `R-015` and `R-016` (`reference`, `auto: true`), like the other
automatic references (`R-005`, `R-008`, `R-009`, `R-012`, `R-014`). The map, the logical model, the normalization
specification and the Bundles do not change; the manifest carries the new SHA-256 of `project.json`. The map's rule
names `subject-auto` and `encounter-auto` become `R-015` and `R-016` when the maps are regenerated by the generator
(#97). Suite: 13 of 13.

## ConceptMap version (12 November 2026)
The six ConceptMaps (`metastra/ConceptMap-*.json`, `motu/ConceptMap-sex.json`) had `version` 1.2.0, the project
format version of the prototype `tools/artifacts.py`. The logical models moved to 1.3.0 with project format 1.3.0;
the ConceptMaps now carry the same version as the logical models, as the TypeScript generator writes them. Only
`version` changed; the manifests carry the new SHA-256. Suite: 13 of 13, Bundles unchanged.
Four of them also had `"description": ""` (the prototype wrote an empty string for a value map without a
description); FHIR does not allow empty strings, and the HL7 validator reported 2 errors in each. The empty
`description` is removed; the six ConceptMaps now validate with 0 errors (`tooling/golden/validate-resources.sh`).

## Valid FHIR resources (12 November 2026, #120)
The HL7 validator found errors in the logical models and the compiled StructureMaps. Fixed in the generator and
here: the maps declare the resource types they create with `uses … as target` (with `as produced` the validator
reports a mode mismatch against the role groups' `target` parameter, and then cannot resolve the target variables);
value-map rule names are FHIR ids (`R-002-S_` → `R-002-S-`, Visit); the logical models have a `definition` on the
root element; the compiled StructureMaps (HL7 `compile`, line endings normalized) carry `status: draft`. The five maps
were recompiled from folders without the old JSON. `tooling/golden/validate-resources.sh` validates every FHIR
resource here (logical models, StructureMaps, ConceptMaps, Bundles; MOTU HospitalStay and Fall through
`bundle-merged.json`): 0 errors. Suite: 13 of 13, Bundles unchanged.

## Unmapped entries in the ConceptMaps (12 November 2026, #119)
The ConceptMaps record every mapping decision: entries whose action is not `use` (`skipInstance`, `absent`,
`setElement`) are listed as deliberately unmapped, with `equivalence: unmatched` and a comment that names the action
(R5: `noMap: true`). `metastra/ConceptMap-painLevel.json` gains `-1` (skipInstance, in a group without a target system,
since the map has two target systems) and `metastra/ConceptMap-osteoStatus.json` gains `0` (skipInstance, in its only
group). The other ConceptMaps, the maps and the Bundles do not change. Every FHIR resource still validates with 0 errors.

## Maps produced by the generator (12 November 2026, #97)
The five maps (`metastra/FirstOverview.map`, `motu/MotuPatient.map`, `motu/HospitalStay.map`, `motu/Fall.map`,
`boolean-value-map/Visit.map`) are now produced by the TypeScript generator (`@cindermed/fml`, `generateMap` and
`printMap`) from the project files, and **are never edited by hand**. Against the hand-written maps they differ only
in comments (the templates of the specification, "Translation rules"), blank lines (none inside groups), the
single-row `identifier` written inline instead of a block (ADR-0011), and Metastra's `subject-auto`/`encounter-auto`
rules, now the rows `R-015`/`R-016`. The HL7 validator 7.0.5 recompiled the five StructureMaps from folders without
the old JSON (line endings normalized, `status: draft` added). The suite passed 13 of 13 in both passes, every
Bundle is identical, and every FHIR resource validates with 0 errors.

## Golden case mimic-iv-demo: a long table (12 November 2026, #105)
**`mimic-iv-demo/` holds public, de-identified demo data under the Open Database License (ODbL) v1.0** (its own
`LICENSE` and `NOTICE.md`): the only non-synthetic rows in the repository. It is a slice of the MIMIC-IV Clinical
Database Demo 2.2 (3 patients, their admissions, 60 lab events, the 46 lab items they use) in its own long format:
one row per measurement, `itemid` says what was measured, `valuenum`/`valueuom` or `value` hold it. Shape covered: a
long table with a code dictionary, three related tables, and an optional relation key (`hadm_id`).

The project maps each lab event row to one Observation (code from a value map on `itemid`, `valueQuantity` from
`valuenum` with the unit text of `valueuom` as the unit and the code of the MIMIC-IV units system, one rule for every
unit (#108), `valueString` from `value` when there is no number, and from
`comments` when there is neither, `note` from `comments`, `referenceRange.low`/`.high` from `ref_range_lower`/`ref_range_upper`
with the same unit, #125) with references through `via` to Patient and Encounter.
Everything else is generator output. `tools/java/RunMap.java` now also takes an array of normalized rows (long tables)
and joins the Bundles of the rows. The merged Bundle (Patients → Admissions → Labevents) validates with 0 errors;
suite: 17 of 17.

`tooling/mimic-on-fhir.test.ts` compares our Bundle with the open MIMIC-IV on FHIR demo (`mimic-on-fhir/`) on the key
fields (identifiers, codes, values, units, reference ranges, times, notes, references resolved to the source keys,
status, category, gender, class): all 66 resources match (#198). The elements only the demo writes are a list in the
test, each with its reason (Patient.birthDate from derived columns, Encounter.location from the transfers table,
Observation.specimen, …), checked exactly, so a new difference fails and a closed gap must leave the list; so is the
units system the demo writes on a number without a unit.

## Manifests and versions from the exporter (12 November 2026, #83)
The four `manifest.json` files are written by the exporter (`@cindermed/export`, ADR-0012) with package version 0.1.0,
the fixtures' own `$schema` references and each folder's `createdAt`; `boolean-value-map` and `mimic-iv-demo` get one
for the first time. Against the prototype's manifests (Metastra, MOTU) they differ only in `generator`, in
`verification` (grammar `passed`, compile `skipped`, `checkedAt`), in the SHA-256 of the StructureMap JSON (the
package carries our JSON, ADR-0007) and in the three `schemas/` entries. The logical models and ConceptMaps carry the
package version, 0.1.0, instead of the project format version. The Bundles do not change.

## Normalizer command (12 November 2026, #76)
`tests/run-all.sh` reads the normalizer command from `NORMALIZE` (default `node tools/normalize.mjs`). The golden
suite also runs it with the TypeScript normalizer (`tooling/golden/normalize-ts.mjs`, same command line, output and
messages) on the maps of the exported packages; maps, normalized rows and Bundles are identical.

## Format update (19 November 2026)
Project schema 1.4.0 (compatible minor version, not released yet): the version only, so that the contract extensions
of module 3 (Coding from a code column, profile slice names in paths) can extend it branch by branch. The example
projects are stamped 1.4.0; their packages were regenerated with `tooling/golden/write-fixture.mjs`: only the
manifests changed (the project's format version and the digest of the cleaned `project.json`). Maps, logical models,
normalization specifications and Bundles are unchanged.
Each extension of 1.4.0 that changes the project schema changes one line of every manifest: the digest of the included
`schemas/mapping-project.schema.json`. With the coding transform (#106) nothing else changed.

## Choice elements with their type (21 November 2026, #156)
The generator now takes element names and choice types from the FHIR definitions (ADR-0023). On a choice element, a
value whose type is not the chosen one is written with that type: `res.value = create('string') as x, x.value = v`.
`type-combinations` gets a golden case for each rule. Its project gains a decimal column `score` (`1.50`), four
component slices, a fixed value, a third Observation and rows R-039 to R-052:
- casts to string on a choice: decimal `1.50` → `valueString: "1.50"` (trailing zeros kept), date, integer and
  boolean;
- a date column on `effectiveDateTime`;
- a dateTime with an offset (`2023-05-04T10:30:00+02:00`) as a constant on `effectiveDateTime` and as a fixed value
  on `RiskAssessment.occurrenceDateTime`;
- a quantity on `Condition.onsetAge`, created as `Age`;
- `Immunization.doseQuantity`, which is not a choice in R4 (the old name list wrote it as `dose`);
- `protocolApplied.doseNumberPositiveInt`, created as `positiveInt`;
- a path through a choice: `valueQuantity.value` with unit, system and code constants, opened with
  `create('Quantity')`.

A dateTime column whose values carry an offset is not covered: the normalization rejects the offset until the time
zone is declared at the border (#107). The package was written with `tooling/golden/write-fixture.mjs`, and the HL7
validator 7.0.5 compiled the map (plus `status: draft`). `tests/type-combinations.py` checks 51 values with their
JSON types, and the Bundle validates with 0 errors. The other examples do not change.

## R5 golden case (21 November 2026, #78)
`r5-visit/` is the first R5 project (`fhirVersion` 5.0.0). The package was written with
`tooling/golden/write-fixture.mjs` and the R5 definitions. It covers:
- the StructureMap in its R5 form (ADR-0007);
- an R5 ConceptMap (`relationship`, `targetVersion`);
- elements that differ from R4: `Encounter.class` as a CodeableConcept list (a coding transform), `actualPeriod`,
  and `Condition.clinicalStatus`, which is required;
- the #156 choice rules in R5: a decimal `1.50` cast to `valueString` keeps `"1.50"`, a dateTime constant with an
  offset, and a quantity on `onsetAge` created as `Age`.

The HL7 engine compiles the map and runs it with `RunMap` (FHIR version as fifth argument). The Bundle validates
in R5 with 0 errors, and `tests/r5-visit.py` checks 13 values with their JSON types.

R5 core does not carry the terminology code systems (`v3-ActCode`, `condition-clinical`), so `RunMap` and
`tooling/golden/validate-resources.sh` load `hl7.terminology.r5#6.2.0` for R5.

**The committed StructureMap JSON is ours, not the engine's compilation.** Validator 7.0.5 compiles the R5 map into
a StructureMap that is not valid R5 (111 errors). After the engine's defects are set aside, the two are identical;
the defects are a closed list in `tooling/golden/compare-structuremap.mjs` (ADR-0007 addendum), and any other
difference fails. Our JSON validates as R5 with 0 errors. The engine runs the map the same way from our JSON, from
its own compilation and from the `.map` text (`tooling/hl7-probes/r5-compile.sh`).

## Golden case concatenation (25 November 2026, #98)
`concatenation/` covers the concatenation transform, on three synthetic rows (all columns, some empty, all empty):

- `R-002`: a categorical and two string columns on `Patient.name.text`, inside the shared block of `name` with
  `R-003` (`name.family`). The block is created when any concatenated column has a value: the partial row has only
  `given`;
- `R-004`: two integer columns on `Observation.valueString`, a choice element, with `/`;
- `R-005`: a decimal (`1.50`, digits kept) and a string column on `Observation.note.text` (markdown), with the
  separator `' · '`. The HL7 engine (validator 7.0.5) stores FHIRPath strings without their escapes, so a quote in
  the separator would break the map; the generator writes such a separator in base64, decoded by FHIRPath
  (`'JyDCtyAn'.decode('base64')`).

The map, the StructureMap JSON (the HL7 compilation, equal to our builder's), the logical model, the normalization
specification and the manifest were written by `tooling/golden/write-fixture.mjs`; the normalized rows and Bundles by
`normalize.mjs` and `RunMap`. The three Bundles validate with 0 errors, and `tests/concatenation.py` checks 9 values:
empty columns are skipped with their separators, and an all-empty row writes no element at all.

## Time zones at the border (27 November 2026, #107)
Project format 1.5.0 declares the zone of a table's (or a column's) date-times; normalization 1.3.0 writes each time
with its offset, from the zone rules the export copies into the specification (ADR-0024). Every example moved to
format 1.5.0 and normalization 1.3.0 with no other change, except:

- `mimic-iv-demo/` declares `America/New_York` on Admissions and Labevents, and maps the times it left out until now:
  `admittime` and `dischtime` on `Encounter.period` (one shared block), `charttime` on `Observation.effectiveDateTime`
  (R-017 to R-019). MIMIC-IV on FHIR applies New York's daylight-saving rules to the shifted dates, and our 66 times
  equal its own (`2113-08-04T18:46:00-04:00`, `2120-01-30T21:07:00-05:00`); `tooling/mimic-on-fhir.test.ts` now
  compares them.

## Golden case time-zone (27 November 2026, #107)
`time-zone/` writes five measurements taken in Rome in local time (`dd/MM/yyyy HH:mm`, table zone `Europe/Rome`) on
`Observation.effectiveDateTime`, and the laboratory's reception time in UTC (a column with its own zone, `Z`) on
`Observation.note.time`:

| Row | Local time | Written as |
| --- | --- | --- |
| P-001 | 15/01/2025 10:00 | `2025-01-15T10:00:00+01:00` (winter) |
| P-002 | 15/07/2025 10:00 | `2025-07-15T10:00:00+02:00` (summer) |
| P-003 | 26/10/2025 02:30 | `2025-10-26T02:30:00+02:00`: the hour occurs twice, the earlier offset |
| P-004 | 26/10/2025 03:00 | `2025-10-26T03:00:00+01:00` |
| P-005 | 30/03/2025 02:30 | none: the hour does not exist, an invalid value (`report-drop`: reported and dropped) |

`tests/time-zone.py` checks the 7 times, and `run-all.sh` checks that the skipped hour is reported. The map, the
StructureMap JSON (the HL7 compilation, equal to our builder's), the logical model, the normalization specification
(with the rules of Europe/Rome, tzdata 2026e) and the manifest were written by `tooling/golden/write-fixture.mjs`; the
normalized rows and the Bundle by `normalize.mjs` and `RunMap`. The Bundle validates with 0 errors.


## Quantity unit text in mimic-iv-demo (27 November 2026, #108)
`mimic-iv-demo` R-011 takes the unit of `valueQuantity` as text from `valueuom` (project format 1.5.0), with
`unitSystem` set to the MIMIC-IV units system, so the text is also the code:
`src.valueuom as u -> q.unit = u, q.system = '…/mimic-units', q.code = u "R-011-unit"`. The 13 unit rules of the
`labUnits` value map become one rule, and a unit missing from a list can no longer be lost: `valueuom` is now a
`string` column, and `labUnits` with its ConceptMap is removed. The Labevents map, its StructureMap JSON (the HL7
compilation, equal to our builder's), the logical model, the normalization specification and the manifest were written
by `tooling/golden/write-fixture.mjs`. The normalized rows and the Bundles are unchanged byte for byte: the value map
wrote the same unit, system and code, and `tooling/mimic-on-fhir.test.ts` still finds all 66 resources equal to
MIMIC-IV on FHIR's, units included.

## Quantities on a nested element (27 November 2026, #125)
`mimic-iv-demo` R-020 and R-021 write `ref_range_lower` and `ref_range_upper` on `Observation.referenceRange.low` and
`.high`, with the unit text of `valueuom` and the MIMIC-IV units system, as R-011 does. The two rows share one
`referenceRange` block, each with its own `create('Quantity')`. 48 of the 60 lab events get a reference range, 0/0
included, the same 48 as MIMIC-IV on FHIR, and `tooling/mimic-on-fhir.test.ts` now compares it.
`type-combinations` R-053 writes `ref_low` alone on `referenceRange.low` (fixed unit kg): a single row on a two-level
path opens the parent inline, `src.ref_low as v -> res.referenceRange as p, p.low = create('Quantity') as q then { … }`,
and `tests/type-combinations.py` checks its value and unit. The maps, the StructureMap JSON of Labevents and Visit (the
HL7 compilations, equal to our builder's), the logical model, the normalization specification and the manifests were
written by `tooling/golden/write-fixture.mjs`; the normalized rows and the Bundles by `normalize.mjs` and `RunMap`.
