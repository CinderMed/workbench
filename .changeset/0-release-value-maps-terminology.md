---
"@cindermed/api": minor
---

Module 8, value maps and terminology: value maps are now made and kept in the UI, and LOINC codes are searched and checked by the server.

- **Value map editor (E1):** a **Value maps** tab lists the project's maps with their target, entries and the rows that use them, and creates, edits and deletes them. The Values cell of a value map row opens its map.
  - Entries scroll quickly even by the thousand, with a filter and "only entries to fix".
  - The editor shows the allowed values of the columns that use the map and have no entry yet, and adds them in one step, with their labels.
- **Value actions (E6):** each value uses its code, skips the resource, sets other elements instead (for example `status = cancelled`), or is left out as missing. A value that uses a code can also set elements.
- **Shared maps (E5):** one map can serve several columns. The transform editor lists first the maps that cover the column, says what each lacks, and makes a new map from the column's values. **Set value map…** puts one map on all the selected rows.
- **Bulk import (E1b):** entries come from a CSV, TSV or Excel file, such as a code table, merged into the map or replacing its entries, with a preview and the rows to fix. **Mark them absent** completes a map in one step.
- **Code search (E2, signed-in app):** a panel in the map editor searches LOINC by text or code and assigns a result to the selected entry. The API searches BioPortal and the LOINC FHIR server, each the fallback of the other, keeps answers for 24 hours, and holds the keys in its environment only (`BIOPORTAL_API_KEY`, `LOINC_USERNAME`/`LOINC_PASSWORD`, optional `LOINC_FHIR_URL`).
- **Checked codes (E4):** when a new or changed code of a system the server serves is saved, the API looks it up, fills an empty display and the version, and records the result. The editor marks each saved code, and validation reports a code the server does not have (`TERMINOLOGY_CODE_NOT_FOUND`, an error) or a display that is not the server's (`TERMINOLOGY_DISPLAY_MISMATCH`, a warning).
- **One-click type fix (D7):** when a column needs a transform to fit its element, the details bar under the grid offers it. A conversion, or the only value map with the element's type, is set at once; otherwise the transform editor opens on it.

Known limitations:

- Only LOINC is searched and checked. Codes of other systems, such as SNOMED CT, are typed by hand and stay "entered by hand".
- Search and checks run in the signed-in app only. The local mode and the CLI never call a terminology server; validation still reports the results saved by the API.
- A code is checked when it is saved, within 8 seconds per save. If the terminology server is down or slow, the map is saved and the code stays unchecked until it is saved again. A project file import keeps the results it holds.
- "Set other elements" sets top-level elements only, and can't be imported from a file.
- A value with an apostrophe in a value map condition is still dropped by the HL7 engine (#204).
- npm publishing is still deferred (#216).
