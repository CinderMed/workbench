# ADR-0032: Automatic references follow the context, and a reference needs the role's id to determine its target

- Status: accepted
- Date: 2026-12-03
- Module: 6 (Roles and references), branch `feature/f1-f3-references`
- Issues: #33 (F1), #34 (F2), #35 (F3)

## Context

F2 fills `subject`, `patient` and `encounter` "from the context", marked automatic. F3 says "a per-visit role points to the Encounter of the same visit through the group keys". The specification doesn't say:

- which element a context fills;
- when the context changes the reference rows;
- what happens to a reference whose target can differ from row to row.

The fixtures show the intended result:

- Metastra: `Condition[1]` (osteoporosis) has the first visit in its context, but no automatic reference to it. Its id is made from `patient_id` only. Observations whose id includes `patient_id` and `encounter_fo` do point to the Encounter, whose id is made from the same two columns.
- `r5-visit`: the Observation's id and the Encounter's id are both made from `patient_id`, and the Observation points to the Encounter.
- MOTU: the automatic references go through the only relation that reaches the patient's id.

## Decision

- **Elements.** The patient of the context fills `subject`, or `patient` when the resource has no `subject`. The encounter fills `encounter`. In both cases the element must be a top-level Reference whose `targetProfile` allows a Patient (or an Encounter), or any resource. The elements are read from the FHIR definitions. Without definitions no automatic reference is made, and the role editor says so: nothing is guessed (strict by default).
- **When.** A role's automatic rows change only when a context slot changes, in the same batch as the role:
  - the automatic rows to the old target go;
  - a row to the new target is made;
  - a row that only changes target keeps its id and code.
    A slot that didn't change is left alone, so the automatic rows of projects written before this version stay as they are. Rows written by hand are never touched. An element a row of the grid already writes gets no automatic row.
- **Resolution (F3).** The id rule says what a resource is made once per. A reference resolves when every id column of the target, seen from the role's table, is among the role's own id columns. In another table, "seen from the role's table" means the column of the relation that pairs it. A resource then has exactly one target.
  - An automatic reference is made only when it resolves.
  - A reference row written by hand that does not resolve is allowed, with a warning. MIMIC-IV lab events are identified by `labevent_id`, yet each one belongs to one admission: the user knows facts the id rule doesn't state.
- **Relation of an automatic reference.** For a target in another table, the automatic reference uses the only relation from the role's table to the target's table that provides the target's id columns (rule 5). With none or several, no row is made and the editor says why.
- **Editing an automatic row by hand** makes it a manual row: `auto` is dropped, and the context no longer changes it.

## Alternatives considered

- **A table's row key also resolves any reference** (one resource per row). Rejected: Metastra has one row per patient, so it would give the osteoporosis Condition an encounter reference the fixture doesn't have. A patient-level fact would also be tied to a visit.
- **Re-deriving all automatic rows on every save.** Rejected: it would delete the MOTU automatic rows, which were written without a context, and it gives the user no stable rows.
- **A static list of `subject`/`encounter` elements per resource type.** Rejected: it guesses for profiles and for R5 changes. The definitions already answer the question.

## Consequences

- The role editor previews the automatic references, or the reason none is made, before saving.
- No contract changes: the rows are ordinary `reference` rows with `auto: true`, as in the fixtures.
