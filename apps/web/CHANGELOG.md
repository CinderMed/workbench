# @cindermed/web

## 1.0.1

### Patch Changes

- Updated dependencies [0aec2df]
  - @cindermed/fml@0.3.3

## 1.0.0

### Minor Changes

- e8087ff: Export page (#277): an Export tab in the signed-in app with the server's full validation (each finding opens its cell in the grid), FML verification with an optional package version, and downloads of the FML package (blocked while the project has errors), the mapping table as CSV (comma, semicolon or tab) or Excel, and the project file. Viewers see the validation only.
- b089327: FML view (G6, #49): the export result gives, for each map, the rule and mapping row of every line; `POST /projects/{p}/verify` returns them with the FML to owners and engineers; the Export tab shows the generated map of each table, read only and highlighted, where each row's code shows the row in the grid, and a row's details open its rules in the FML view.

### Patch Changes

- Updated dependencies [264b19c]
  - @cindermed/normalizer@0.2.3

## 0.9.0

### Minor Changes

- 1c2f6e6: Bulk value map import (E1b): entries imported from a CSV, TSV or Excel file with column mapping, preview, merge or replace and the conflicts that block it; "Mark them absent" completes a map with the allowed values it does not cover.
- d9a789b: Coding verification (E4): the API looks up every new or changed code of a system it serves when it is saved, fills an empty display and the version, and records `verified`, `displayMismatch` or `notFound`; unchanged codes keep their result, and a save never fails because the terminology server is down. Integrity rule 11 reports `TERMINOLOGY_CODE_NOT_FOUND` (error) and `TERMINOLOGY_DISPLAY_MISMATCH` (warning), and the value map editor marks the result of each saved code. `codingsIn`, `isCoding` and `codingKey` find the Codings of any project object.
- faefc95: Shared value maps (E5): the transform editor offers first the maps that fit the row's column, says how each fits and which rows share it, and makes a new map for the column; the grid sets one value map on several selected rows at once.
- 23cc418: Terminology providers (E2): BioPortal search and the LOINC FHIR terminology server, each the fallback of the other, with a 24-hour in-memory cache. The API serves `GET /api/terminology`, `/api/terminology/search` and `/api/terminology/lookup` to signed-in users, with the keys only in its environment; the value map editor of the signed-in app searches codes and assigns one to an entry.
- 0f5b237: One-click fix of `TYPE_NEEDS_TRANSFORM` (D7, #194): the type check gives the transform a row needs as a structured `fix` on its result (a conversion, a value map with the element's type as target, or the quantity transform), and the grid's details bar applies it at once when it needs nothing more, or opens the transform editor on it with the matching value maps first.
- 2bf8453: Per-value actions (E6): a value of a value map can set other elements instead of a code, or as well as its code, edited in a dialog of their own; role fixed values and value actions share the same element and value fields.
- 7aa3408: Value map editor (E1): a Value maps tab lists, creates, edits and deletes the project's value maps; entries are virtualized and filtered, the allowed values without an entry are shown and added in one step, and the Values cell of a value map row opens its map.

### Patch Changes

- Updated dependencies [d9a789b]
- Updated dependencies [0f5b237]
  - @cindermed/model@0.8.0
  - @cindermed/fhir-defs@0.3.0
  - @cindermed/fml@0.3.2
  - @cindermed/normalizer@0.2.2

## 0.8.0

### Minor Changes

- a36e989: The Roles tab draws the reference graph of screen 6 (F5, module 6 subset, #262). Each role is a box coloured by its table and each reference an arrow labelled with its element. Arrows are dashed when automatic, and an arrow to another table names its relation. A role comes after the roles it points to, and a role with no reference in or out is marked. A click or Enter on a box opens the role. A list of the references is there for screen readers.
- 8d33544: References between roles (F1–F3, #33–#35):

  - **Automatic references (F2).** The context of a role fills its `subject` (or `patient`) and `encounter` with automatic reference rows, previewed in the role editor and saved with the role. When the context changes, they move or go. Rows written by hand are never changed.
  - **Resolution (F3).** A reference resolves when the target's id columns are among the role's own, through the only relation that reaches them for a role of another table. A per-visit Observation points to the visit's Encounter; a Condition made once per patient doesn't. No reference is made otherwise.
  - **Reference rows in the grid (F1).** **Add reference row** points a role's element to a role the element allows, through a relation for a role of another table. A relation that misses the target's id is refused, and the dialog warns when one resource could point to several targets.

- a5791f5: Roles say how many resources they make, their context and when they are created (C2–C4, #28–#30): one per row or one per group of key columns (starting from the table's row key); the Patient and Encounter roles of the context, proposed when there is only one; and a guided creation condition, rules on the table's columns (is not empty, is, is not, is one of, …) joined by all or any, with the allowed values of categorical columns as choices. A condition the guide cannot show is kept as it is.
- 0aa5052: Roles (C1, #27): a role's resource type is chosen from the resource types of the project's FHIR version, and its optional profile from the profiles of that type in the project's packages; a role also takes a description. The Roles tab shows each role's type and profile, how many resources it makes and when it is created, and filters the roles.
- 39120dc: Roles take fixed values and an id rule (C5, C6, #31, #32): constant elements such as `status = final` or a concept code, chosen with the path picker and typed like a constant (codes typed by hand show "not checked"); and the rule of the stable ids, fixed text then key columns, hashed or readable, with a preview of the ids' shape and length and the FHIR limits checked. Values and rules not changed are saved back exactly as they were.
- 57f08c6: Relations between tables are declared in the Source tab (B11, #110): the table that points, the table pointed to and their paired columns, proposed from the key of the table pointed to and matched by name; many to one or one to one. Pairs need columns of the same type, used once; the dialog names the roles whose ids the relation cannot rebuild, and the list shows how many references use each relation, which can be edited or deleted.

## 0.7.0

### Minor Changes

- a8f7fbb: Module 5, the source: a project's tables are now imported, described and corrected in the signed-in app, and the app looks like the specification's mock-ups.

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

- b2b82c8: The signed-in app now runs the FHIR checks and the path picker in the production build (#230, ADR-0030). The API builds each project's FHIR definition index from its FHIR version and IG packages, keeps it on the `fhir-packages` volume, and serves it to the project's members. The validation worker reads it through the page, never with the access token. A new FHIR packages panel on the projects page shows whether a project's definitions are ready. Owners can add a package from packages.fhir.org, upload an IG package as a `.tgz` file (A1, used by that project only), and remove a package.
- 69258f2: The import wizard reads code tables (B3, #111): one row per allowed value of a column, such as MIMIC-IV `d_labitems`. Choose the code, label and optional code-system columns of the file, and the column of the project that gets them as allowed values; existing values are kept and updated, or replaced. It can also create a draft value map from the codes to a code system. The codes are shown in a virtualized list, so tables of thousands of codes stay usable.
- 8e78903: Each table of the Source tab has a column dictionary (B4, B5). It lists every column with its label, type, section, semantic description and allowed values, and flags the columns without a description. An editor changes a column's type with its formats (date format, time zone, decimal separator, multiple-choice separator), its label, section, description and missing values, and its allowed values: edited one by one, or pasted as `1, yes | 0, no`. The table's time zone is set there too, and changes that would leave a column invalid cannot be saved.
- 9237ae1: The import wizard reads dictionaries too (B3): one row per variable, each column of the file given a role (variable name, label, description, type, value label, value code, section, or ignore), proposed from the headers. Rows without a variable name become allowed values of the variable above, and rows with only a label become sections (the Metastra format). Before confirming, the review shows the variables, sections and allowed values, with fixable warnings: type rules for the file's types, variables without a type, values without a code, how multiple choices are written, and tidied names. The settings are saved as the table's import profile and can be reused for another sheet. The Metastra FirstOverview sheet gives 100 variables in 11 sections.
- 87b77aa: The signed-in app has a Source tab with an import wizard (B1, B2, ADR-0031). A CSV, TSV or Excel file becomes a new table: choose the file and the sheet; check the encoding, delimiter, header row and rows to skip on a preview; then review each column's name and inferred type. The file is read in the browser and never uploaded. Only names, types, formats and the import settings become part of the project, never a value. Excel workbooks are read by a small reader of our own on fflate.
- a69ad80: A project can hold several tables (B11), such as patients, stays and events: each imported data file becomes one more table with its own column dictionary. The import review takes the table's description and its row key, checked on the file's rows (blank or repeated keys are counted, never shown). The list of tables shows each table's description and row key, and a table's menu edits its name, description and row key (warning that a new key changes the resource ids) or deletes it with its columns, saying first what uses it.
- 6179440: The column dictionary of a table is now its source editor (B6): variables grouped by section, with their allowed values, origin (imported or created by hand) and how many mapping rows or roles use them, and a search. Variables can be created from scratch, renamed (the data's name stays as the alias the FML reads), moved to a section, duplicated, merged (two entries of the same data column become one, and every use points at the one kept), split into several columns, and deleted, each dialog saying what uses the variable first. Sections can be added and renamed.
- 3b526ba: The web app follows the specification's mock-ups more closely (#239): a dark header with "Projects / <project>" navigation, the FHIR release and the project's source; counters of approved and to-review rows above the grid; review statuses as coloured chips and roles in violet; a comments column in the grid; and a detail panel for the active row with its comments and a box to add one. The look comes from one Mantine theme.

## 0.6.0

### Minor Changes

- 734e995: Module 4, the platform: several people now work on the same projects through the API, signed in with Keycloak.

  - **Sign-in and roles (A2):** the API checks Keycloak's access tokens and the specification's permissions for the five project roles. Owners invite members by email, change roles and remove members; anyone can leave.
  - **Projects (A1, H3):** the signed-in app lists your projects. You can create one (with its first table), import a project file, and export a project as JSON.
  - **The grid on the API:** a project opens in the same grid and roles as the local mode, and every change is saved through the API.
  - **Safe concurrent saving (A3):** every write carries the version it read. If someone else saved the same object meanwhile, a dialog compares the two versions and you choose which to keep. Bulk changes are one transaction (D8).
  - **Statuses (A5):** only owners and reviewers approve. Editing an approved object sets it back to To review.
  - **Comments (A6):** threads on rows, cells, roles, columns, value maps and their entries, with replies, resolution and `@Name` mentions (project format 1.6.0).
  - **History:** every write keeps the state it leaves each object in; the history screen and restore are V2.

  The Docker images now hold the whole platform. The API needs `DATABASE_URL`, `OIDC_ISSUER` (and `OIDC_JWKS_URL` when it reaches Keycloak at another address) and, behind a proxy, `TRUST_PROXY`; see `.env.example`. The grid's local mode stays a developer tool on `127.0.0.1`.

  Known limitations:

  - #230: the production build has no FHIR definitions yet, so the grid's FHIR checks and the path picker work only in the development server.
  - No email is sent: an invited person joins when they sign in with the invited address, and a mention is only text.
  - FHIR packages are typed as `name#version`; uploading a `.tgz` package comes with module 5.
  - Viewers and reviewers see the grid's editing controls; the API refuses what their role cannot do, with the reason.
  - Changing a comment's text is in the API, not yet in the app.
  - npm publishing is deferred (#216); #204 and #194 are still open.

- c6ae4fc: The signed-in app shows the user's projects (A1, H3, #18): the list with the user's role, a new project, a project file imported, and a project exported as JSON. A new project has a name, a description, a FHIR version (R4 or R5), a canonical base, its IG packages and its first table with the column names, because a project always has at least one table. Every API call carries the user's access token, which is renewed before it expires, and a session that has ended signs the user in again. In development, `VITE_APP_MODE=api` starts the signed-in app instead of the local mode. `checkHeader` and `newProject` (the project of `cindermed init`) move to `@cindermed/model`, as ADR-0022 planned, so the CLI and the web app make new projects the same way.
- 523c282: The members of a project (A2, #19): each project's Members dialog lists who has which role and the invitations waiting. Owners invite by email with a role, change roles, remove members and withdraw invitations, and anyone can leave a project. No email is sent: an invited person joins when they sign in with that address. What the API refuses, such as removing the last owner, is shown with its reason.
- 0be01d5: Comments in the signed-in app (A6, #43). A project opened through the API has a Comments tab. It shows the threads on rows (or one of their cells), roles, columns and value maps (or one of their entries), filtered to all, the unresolved ones or those that mention you. You can comment, reply, resolve or reopen, and delete, and `@Name` mentions someone. Refusals from the API are shown with their reason.
- f86f633: The mapping grid on the API (#221). **Open** on a project shows the grid and roles of the local mode, saved through the API: every change is one batch with the versions it read, and the grid then shows what the server holds. If someone else saved an object meanwhile, a dialog compares the two versions field by field. You keep yours, which is saved on top of theirs, or keep theirs (A3). The open project stays in the URL. The API gives the grid the project file with every object's version (`GET /api/projects/{p}/file`). The local mode is unchanged and stays the default of the development server.

### Patch Changes

- Updated dependencies [c6ae4fc]
- Updated dependencies [5b71dd7]
  - @cindermed/model@0.7.0
  - @cindermed/fhir-defs@0.2.1

## 0.5.0

### Minor Changes

- 6b56067: A quantity can take its unit text from a column (project format 1.5.0, #108): `unitColumnId` without `unitValueMapId` writes `src.uom as u -> q.unit = u`, one rule for any number of units, such as MIMIC-IV's `valueuom`. The new optional `unitSystem` also writes the text as the code of that system (`q.system = '<system>', q.code = u`); the schema accepts it only with `unitColumnId` and without `unitValueMapId`. Before, a unit column without a value map wrote no unit. The mapping table names the unit text and its system, and the grid's quantity editor offers "Unit text from a column" with the optional code system.
- 0abf6a6: The generator writes the concatenation transform (D5, #98): `src where ($this.a.exists() or $this.b.exists()) -> res.element = evaluate(src, $this.a.toString().combine($this.b.toString()).join(' '))`. The columns are joined in the row's order with the separator (a space by default), empty columns are skipped, a decimal keeps its digits (`1.50`), and an all-empty row writes no element. A separator with `'` or a control character is written in base64 and decoded by FHIRPath, because the HL7 engine loses the escape of a quote. `cindermed export` no longer refuses concatenations (`TRANSFORM_UNSUPPORTED` stays for expert expressions). The grid's transform editor offers concatenation again.
- aa27f95: Module 3b (long tables and the publishing groundwork): the generator writes choice elements with their chosen type (#156), the concatenation transform (#98), a quantity's unit taken as text from a column (#108) and quantities on a nested element such as `referenceRange.low` (#125). Time zones are declared at the border (#107): a table or column names a fixed offset or an IANA zone, daylight saving is applied from a tzdata snapshot copied into each normalization specification, and a date-time with a time and no zone is an error (`TIME_ZONE_MISSING`). The export manifest pins every FHIR package by the SHA-256 of its tarball (#146). An R5 golden case (#78) and the MIMIC-IV demo slice join the golden suite; the slice matches the MIMIC-IV on FHIR demo on its key fields, with the accepted differences listed and checked (#198).

  Formats: project 1.5.0, normalization 1.3.0, manifest 1.1.0; older files are read as they are.

  **Not published to npm:** publishing is deferred after the MVP (#216). Every pull request packs the core packages and the CLI and checks the tarballs; use them from the repository as before (`pnpm -r build`, `pnpm cindermed …`).

  Known limitations:

  - #204: a value-map condition on a value with an apostrophe (`Crohn's`) is read wrongly by the HL7 engine, which drops FHIRPath escapes; avoid such source values in value maps for now.
  - The grid edits neither `dateFormat` nor `timeZone`: a `TIME_ZONE_MISSING` error is fixed in the project file until the column dictionary (B4, module 5).
  - R5 projects do not load `hl7.terminology.r5` by default: bindings to its value sets are checked only when the project lists the package in `project.packages`.
  - #194: a cell with `TYPE_NEEDS_TRANSFORM` names the transform to use, but it is still set by hand.
  - The grid still runs only in the local mode, with no login, until module 4; the Docker images do not contain it.

### Patch Changes

- Updated dependencies [cd92662]
- Updated dependencies [6b56067]
- Updated dependencies [29d3164]
- Updated dependencies [e625743]
- Updated dependencies [5b5460c]
- Updated dependencies [3d4a3f1]
  - @cindermed/fhir-defs@0.2.0
  - @cindermed/model@0.6.0

## 0.4.0

### Minor Changes

- 3801a69: `cindermed fhir-index <project.json> --out <folder>` writes the compact FHIR definition index of a project's FHIR version and packages (#173, ADR-0021); the web app's dev server serves `apps/web/.fhir-index` under `/fhir-index/` to the local mode, on localhost only and never in the production build.
- 0042c61: Mapping grid (D1, #36) in the local mode: one table at a time, with a switcher for projects with several tables; one line per mapping row and one per column without rows; virtualized rows (TanStack Table and TanStack Virtual); keyboard navigation and editing of Role and Element, saved object by object through the storage interface, with refused values kept in their cell with the reason.
- 1aa9dcb: Two groupings in the mapping grid (D2, #37): rows grouped by source section or by target role, with a toggle; each group has a header with its row count that closes and opens with Enter or a click; rows without a section or a role come last.
- f494531: Path picker (D3, #38): Enter or a double-click on an Element cell opens the element tree of the row's role, from the FHIR definitions of the local mode, with cardinality, types and choice elements under their concrete names; it is searched by name, opened from the keyboard, and the chosen path is saved to the row. F2 still types the path by hand.
- 7d6d47b: Named slices (D4, #39) in the local mode: on a repeating element such as `component`, the path picker names a repetition (`component[nrs]`) with a fixed value that tells it apart (a code, entered as `manual`, or a simple value), saves it in the role and shows it under its element for the rows to write to; the role editor lists each role's slices and deletes one after saying how many rows write to it.
- 651e7a9: The path picker checks each element against the row's column and transform (D5, #40; type compatibility in the grid, point 1): an element the row can never be written to is greyed, cannot be chosen and shows why; one that needs another transform can be chosen, and the picker names the transforms.
- b51be33: Guided transforms (D5, #40) in the local mode: Enter, F2 or a double-click on a Transform or Values cell opens the row's transform editor (copy, conversion with the input format, value map, quantity with a fixed UCUM unit or a unit column and its value map, coding with a display column; concatenation is not offered until the FML export can write it, #98) and the `repeat` of a multiple-choice row; "Add constant row" adds a row with a typed value and no column.
- 722b414: Findings in the local mode (D7, #16): a details bar under the grid shows the severity, code and message of every finding on the selected cell, from the mouse or the keyboard (aria-describedby); a tooltip shows them on hover; "Show all findings" lists every finding with its row and column, and choosing one selects its cell, switching table or opening its group.
- c02ad7d: Inline validation in the local mode (D7, #16): after every change the project is checked in a Web Worker with the same rules as `cindermed validate` (schema, integrity, quality, and the FHIR checks with the definitions from `cindermed fhir-index`); the grid colours error cells red and warning cells yellow with the reasons, a summary shows the counts and whether the FHIR checks ran, and results of an older run are dropped.
- c080852: Filters and bulk actions (D8, #41) in the local mode: filters by review status, role and section; rows selected with Space, Ctrl or Cmd-click, Shift-click or "Select all shown"; a role or a review status set on all selected rows in one change. The role editor keeps the Index field empty while it is cleared, so a typed index replaces the proposed one, and refuses an empty index.
- bcdac1f: Module 7 (the mapping grid, in the local mode): the spreadsheet-style grid with groups by section or role, the path picker with named slices, guided transforms, filters and bulk actions (D1–D5, D8), a minimal role editor, inline validation with the same checks as `cindermed validate` (D7), and two CLI commands: `cindermed init` (an empty project from a data file's header) and `cindermed fhir-index` (the FHIR definitions for the browser).

  **The grid runs only in the local mode**: the Vite development server on your own computer, bound to `127.0.0.1`, editing one project file. Start it from the repository root with `pnpm -r build`, then `pnpm --filter @cindermed/web dev`, and open `http://127.0.0.1:5173`; write the FHIR definitions once with `pnpm cindermed fhir-index <project.json> --out apps/web/.fhir-index`. The production build and the Docker images, `workbench-web:0.4.0` and `latest` included, **do not contain the grid**.

  No login, no shared projects and no API storage until module 4: the local mode has no login and must never be exposed on an address other people can reach.

  Known limitations:

  - #156: on a choice element (`value[x]`), a value whose type is not the chosen one is reported as `TYPE_MISMATCH` and greyed in the path picker, until the generator writes choice elements with an explicit type.
  - #194: a cell with `TYPE_NEEDS_TRANSFORM` names the transform to use, but it is set by hand in the transform editor; a one-click fix is planned.
  - #98: concatenation is not offered in the transform editor until the FML export can write it; a row that already has one (from a project file) shows a notice, and `cindermed export` refuses it (`TRANSFORM_UNSUPPORTED`).
  - Review statuses can be set in bulk, but statuses and comments as a workflow (A5, A6), with who may set them, come with module 4.

- e09995c: Minimal role editor in the local mode (#174): a Roles tab to create, edit and delete roles (resource type, index, label, table), with the next free index and a default id rule from the table's row key; deleting a role that rows use asks first and keeps the rows, which then show an error.
- 232b1ec: Local mode of the web app (#173, ADR-0021): in the Vite dev server only, bound to 127.0.0.1 (any other address stops the server), the app opens a project file from this computer, keeps it in memory and saves it back object by object through `LocalFileStore`; the production build does not contain it. `@cindermed/model` adds `applyChanges` (create, update and delete of project settings, tables, columns, relations, roles, rows and value maps, refused only when the result would not match the schema), `nextRowCode` and `objectKey`.

### Patch Changes

- 84850af: Third-party dependencies are pinned to the exact versions already in the lockfile (no version changes).
- d1857df: Inline validation: every run of the validation worker answers, with the error when a check fails (the summary says the check failed and why), a failed opening of the FHIR definitions is retried on the next run, and only the newest waiting request runs next, so fast edits never build a queue.
- Updated dependencies [84850af]
- Updated dependencies [232b1ec]
  - @cindermed/model@0.5.0
  - @cindermed/fhir-defs@0.1.1

## 0.3.0

### Minor Changes

- 3161ab2: Module 3 (FHIR definitions and validation): the compact FHIR definition index and package loader (`@cindermed/fhir-defs`), and `cindermed validate` and `cindermed export` checking a project against the FHIR definitions of its version, R4 or R5 (D7: paths, type compatibility, bindings, cardinality in a first version; F4: references). FHIR errors block the export. Project format 1.4.0 adds a Coding or CodeableConcept from a code column (`coding` transform) and profile slice names that start with an upper-case letter (`category[VSCat]`). The API and web app do not use them yet.

  Known limitations:

  - #156: the generator writes choice elements by their base name, so the HL7 engine takes the type of the value. Until this is fixed, the combinations it cannot run are reported as `TYPE_MISMATCH`: on a choice element, a value whose type is not the chosen one; a quantity into Age, Duration, Distance or Count.
  - Cardinality, first version: `DUPLICATE_TARGET` is a warning, and only conditions on the same column (different values, or a value against none) are recognised as exclusive.
  - #146: the export manifest does not yet record the SHA-256 of each FHIR package a project uses (planned before npm publishing, module 3b).

## 0.2.0

### Minor Changes

- bcface3: Module 2 (Generator and package): the FML generator (G2) with the logical models and normalization specs (G1), ConceptMaps from value maps (G3), the grammar check against `mapping.g4` (G10), the export package with its manifest (G7, `cindermed export`), the reference normalizer, and the mapping table as CSV and XLSX (H1, `cindermed mapping-table`). The API and web app do not use them yet.

  Known limitation (#134): some column names produce a map that passes `mapping.g4` but that the HL7 engine rejects when it parses the FHIRPath conditions. So far this has been seen with names whose second character is `_` (for example `a_b` or `c__mood`); the exact rule and the fix are planned for the start of module 3. Until then, rename such columns.

## 0.1.0

### Minor Changes

- 48047b9: Module 1 (Domain core): the project model with its JSON Schemas and generated types, the eight integrity rules (structural parts), the JSON project file (H3), and the `cindermed validate` command. The API and web app do not use them yet.

## 0.0.1

### Patch Changes

- 4735681: First development stack: the API answers `GET /api/health`, and the web app signs users in through Keycloak (authorization code flow with PKCE) and shows who is signed in. `docker compose up` starts the web app, the API, PostgreSQL and Keycloak with a development realm.
