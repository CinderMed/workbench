---
"@cindermed/web": minor
---

Module 5, the source: a project's tables are now imported, described and corrected in the signed-in app, and the app looks like the specification's mock-ups.

- **Import (B1, B2, ADR-0031):** CSV, TSV and Excel files are read in the browser; only their structure (names, types, formats) reaches the API, never a data row. A wizard picks the sheet, encoding, delimiter, header row and rows to skip, with a preview, and proposes names and types.
- **Dictionaries (B3):** a dictionary with one row per variable, such as the Metastra FirstOverview (100 variables, 11 sections), becomes a table with labels, descriptions, sections and allowed values. Its column roles, type rules and fixable warnings are kept as a reusable import profile. A code table, such as MIMIC-IV `d_labitems`, becomes the allowed values of a column, optionally with a draft value map.
- **Column dictionary and source editor (B4–B6):** each column's type and formats, label, section, semantic description, missing and allowed values (pasted as `1, yes | 0, no`). Variables are added, renamed (the data's name stays as the alias the FML reads), moved, duplicated, merged, split and deleted, each dialog saying first what uses the variable.
- **Several tables (B11):** each data file imported becomes one more table, with its description and row key, checked on the file's rows. MOTU's three tables are imported into one project. Relations between tables come with the roles in module 6.
- **FHIR definitions from the API (#230, ADR-0030):** the production build checks projects against the FHIR definitions the API builds from the project's FHIR version and IG packages. Owners add packages from packages.fhir.org or upload a `.tgz` (at most 50 MB).
- **Mapping table (#132):** every sheet has an Issues column with the result codes of its line.
- **UI pass (#239):** a header with "Projects / <project>", the FHIR release and the source; approved and to-review counters; status chips; a comments column and a detail panel for the active row, with its comments.

Known limitations:

- The Source tab is in the signed-in app only: the local mode opens project files, never data files (ADR-0021).
- A file is imported again as a new table; re-importing over an existing table, with its differences, is not there yet.
- Columns without a semantic description are flagged in the UI only; a validation result for them is #247.
- npm publishing is still deferred (#216).
