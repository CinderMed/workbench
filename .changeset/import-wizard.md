---
"@cindermed/web": minor
---

The signed-in app has a Source tab with an import wizard (B1, B2, ADR-0031). A CSV, TSV or Excel file becomes a new table: choose the file and the sheet; check the encoding, delimiter, header row and rows to skip on a preview; then review each column's name and inferred type. The file is read in the browser and never uploaded. Only names, types, formats and the import settings become part of the project, never a value. Excel workbooks are read by a small reader of our own on fflate.
