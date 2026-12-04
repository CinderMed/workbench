---
"@cindermed/web": minor
---

References between roles (F1–F3, #33–#35):

- **Automatic references (F2).** The context of a role fills its `subject` (or `patient`) and `encounter` with automatic reference rows, previewed in the role editor and saved with the role. When the context changes, they move or go. Rows written by hand are never changed.
- **Resolution (F3).** A reference resolves when the target's id columns are among the role's own, through the only relation that reaches them for a role of another table. A per-visit Observation points to the visit's Encounter; a Condition made once per patient doesn't. No reference is made otherwise.
- **Reference rows in the grid (F1).** **Add reference row** points a role's element to a role the element allows, through a relation for a role of another table. A relation that misses the target's id is refused, and the dialog warns when one resource could point to several targets.
