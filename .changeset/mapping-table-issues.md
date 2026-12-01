---
"@cindermed/export": minor
"@cindermed/cli": minor
---

The mapping table has an Issues column on every sheet: the codes and severities of the validation results on that line's mapping row, role, column or value map entry (a value map's own results on each of its lines, a table's on its first column). `mappingTables(project, results)` takes the results; `cindermed mapping-table` passes the project's schema, integrity and quality findings. Codes only, never the messages.
