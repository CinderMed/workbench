# ADR-0031: Import files are read in the browser, and only their structure reaches the API

- Status: accepted
- Date: 2026-11-30
- Module: 5 (Source), branch `feature/b1-b2-import-wizard`
- Issues: #21 (B1), #22 (B2); the dictionary import (#23) and code tables (#111) follow the same rule

## Context

The specification has the API take the import file: `POST /projects/{p}/imports` uploads it and returns a preview, `PUT …/imports/{i}` changes the settings, `POST …/imports/{i}:commit` creates the table. An `import_sessions` table keeps the uploaded file for 24 hours.

N1 says that only headers, the dictionary and pseudonymised sample rows may enter the workbench. The database "holds no patient data". A data file uploaded by mistake, a real extract instead of a sample, would then sit in the database for a day. The only way to keep that from happening is never to send it.

ADR-0021 also says the web app "opens project files only, never data files"; the CLI was the only reader of data files. That rule was written for the local mode, and it still holds there.

On 2026-11-30 the user chose to read import files in the browser.

## Decision

- **The signed-in app reads the file in the browser.** It parses, previews and infers types locally. The API receives only the result: a new source table, through the batch route every other change uses (`POST /projects/{p}/entities:batch`, ADR-0028), with its columns.
- **What reaches the project.**
  - The table: its name, its time zone when date-times need one, and the import settings (`Source.import`: file name, sheet, kind, encoding, delimiter, header row, rows to skip, date of the import).
  - For each column: name, original name (the header, when the name differs), type, date format, decimal separator.
  - No cell value. Later branches add dictionary content (labels, descriptions, sections and allowed values from a dictionary or a code table, B3, B5). That content is a dictionary, as N1 allows, not data rows.
- **No import sessions.** The `import_sessions` table and the three `/imports` routes are dropped from the specification. A wizard's state lives in the page until it is confirmed or cancelled.
- **Readers.**
  - Delimited text: the normalizer's CSV reader and decoder (ADR-0010). The preview reads the file exactly as the conversion will: quotes, line breaks inside cells, the four encodings of the normalization schema.
  - Excel: a small reader of our own, on `fflate` (already a dependency of `export`, same version) and the browser's `DOMParser`. It reads sheet names, shared and inline strings, numbers, booleans, errors and formula results. A number with a date format becomes an ISO date or date-time, in the 1900 or 1904 date system. It reads only the parts it needs, and refuses a part over 100 MB or 200 MB in all once uncompressed.
  - A text file over 50 MB is refused: the workbench works on headers or samples (N1).
- **Inference proposes, the user decides.** A type is inferred only when the model's own cell parsers accept every value (`parseInteger`, `parseDecimal`, `parseDate`, `parseDateTime`), so the conversion accepts what the wizard proposed. The review shows every type, and the user can change it.
  - Leading zeros (`007`) stay text.
  - `0`/`1` is an integer, not a boolean.
  - A date that reads both as day/month and month/day is flagged as ambiguous.
  - A date-time with a time needs the table's time zone before the import can be confirmed (rule 10, TIME_ZONE_MISSING).
- **Names.** A header's spaces and line breaks are collapsed and trimmed into the column name, because a name has no outer spaces (schema `Name`). The header stays as `originalName`, the alias the FML reads. Duplicate or missing names block the import until fixed.
- **Columns without a header** are left out, with a warning: the conversion reads columns by header, so it could never read them.
- **Local mode unchanged.** The import is in the Source tab of the signed-in app only; the local mode still opens project files only (ADR-0021).

## Alternatives considered

- **The specification's upload with import sessions.** The server could share the parsing code with the CLI, but every preview would send the file, and a real extract would be stored for 24 hours.
- **Parse on the server without storing.** Still sends every row over the network to the API on each preview, and the API's logs and errors would handle data values.
- **exceljs or SheetJS for Excel.** A new dependency, much larger than what the wizard needs; the user chose a small reader on `fflate`.

## Consequences

- No data row reaches the API or the database through the import. The tests check that a created table holds none of the file's values.
- The specification's data model and REST API tables lose `import_sessions` and the `/imports` routes.
- A very large file can make the page slow while it is parsed. Files are capped at 50 MB, and the workbench is meant for headers and samples. Parsing can move to a Web Worker without changing what is saved.
- Re-importing a file and comparing it with the current source (B7, V2) will also run in the browser.
