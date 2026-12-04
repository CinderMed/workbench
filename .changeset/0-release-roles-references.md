---
"@cindermed/api": minor
---

Module 6, roles and references: the roles of a template, the references between them and the relations between tables are now made in the UI.

- **Roles (C1–C6):**
  - **Type and profile:** the type comes from the FHIR version's list and the profile from the project's packages, with a description.
  - **Multiplicity:** how many resources a role makes, one per row or one per group of key columns.
  - **Context:** the Patient and Encounter the role belongs to, proposed when there is only one.
  - **Creation condition:** set through a guide, with rules on the table's columns. A condition beyond the guide is kept as it is.
  - **Fixed values:** codes typed by hand show "not checked" until module 8.
  - **Stable id rule:** hashed or readable, with a preview of the ids' shape and length, never a data value.
- **Relations between tables (B11):** declared in the Source tab. The pairs are proposed from the key of the table pointed to and matched by name, need columns of the same type, and show which references use them.
- **Automatic references (F2, F3, ADR-0032):** a role's context fills its `subject` (or `patient`) and `encounter`, previewed in the role editor and saved with the role.
  - A reference is made only when the target's id columns are among the role's own: a per-visit Observation points to the visit's Encounter, a Condition made once per patient doesn't.
  - For a role of another table, the reference goes through the only relation that reaches the target's id.
- **Reference rows in the grid (F1):** **Add reference row** points an element to a role its `targetProfile` allows, through a relation for a role of another table, with rule 5 checked.
- **Reference graph (screen 6, a first version of F5):** under the roles list.
  - Each role is a box coloured by table, and each reference an arrow labelled with its element.
  - Arrows are dashed when automatic; a role with no reference is marked; a box opens its role.

Known limitations:

- Automatic references need the FHIR definitions: without them, add reference rows in the grid.
- The reference graph has no zoom, dragging or editing yet (F5, V2), and sits under the list rather than beside it.
- Relations are declared in the signed-in app's Source tab only. The local mode keeps the relations of the project file.
- npm publishing is still deferred (#216).
