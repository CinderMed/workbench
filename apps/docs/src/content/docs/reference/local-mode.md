---
title: Local mode
description: Work on a project file in the browser on your own computer, without a server or login.
---

The local mode of the web app works on one project file on your computer, with no server, no database and no login. It is the mapping grid's mode until the platform arrives (module 4), and stays a developer tool afterwards.

:::caution
The local mode has no login, so it runs only on your computer: the development server listens on `127.0.0.1` and refuses to start on any other address, also with `--host`. Never run it on an address other people can reach. The production build and the Docker image do not contain it.
:::

## Start it

Build the packages once, then start the development server from the repository root:

```bash
pnpm -r build
pnpm --filter @cindermed/web dev
```

Open `http://127.0.0.1:5173`. A project to start from can be written with [`cindermed init`](/workbench/reference/cli/#cindermed-init).

The grid checks the project against the FHIR definitions in the browser, with the same rules as the command line. Write the definitions of the project's FHIR version and packages once (again when the project's packages change):

```bash
pnpm cindermed fhir-index my-project.json --out apps/web/.fhir-index
```

The development server serves that folder under `/fhir-index/`, only on `127.0.0.1`. The folder is not in git and not in the production build.

### The signed-in app in development

The local mode is the development server's default. To work on the signed-in app instead (projects, members and, later, the grid on the API), start the API, the database and Keycloak with Docker Compose, then start the development server with `VITE_APP_MODE=api`:

```bash
docker compose up --detach db keycloak api
VITE_APP_MODE=api pnpm --filter @cindermed/web dev
```

Sign in with one of the realm's test users (`owner`, `mapper`, `reviewer`, `engineer`, `viewer`; password `cindermed-dev` by default). The development server forwards `/api` to the API on `localhost:3000`. It signs in at the `OIDC_ISSUER` of the repository's `.env`, the address the API checks tokens against, as Docker Compose does for the web image: with Keycloak moved to another port (`KEYCLOAK_PORT=8091`, `OIDC_ISSUER=http://localhost:8091/realms/cindermed`), nothing else is needed. `VITE_OIDC_AUTHORITY`, when set, takes precedence.

The header shows where you are: **Projects / <project>** (click **Projects** to go back to the list), the project's FHIR release (`FHIR R4`) and its source (the file and number of columns of a project with one imported table, or the number of tables and columns). The open project stays in the address (`?project=<id>`), so a reload keeps it.

**Open** on a project shows the same grid and roles as the local mode, saved through the API, and a **Comments** tab: threads on a row (or one of its cells), a role, a column or a value map (or one of its entries), with replies, resolution and `@Name` mentions, filtered to the unresolved ones or to those that mention you. No email is sent. If someone else saved an object you were changing, a dialog compares your version with theirs, field by field, and you choose which to keep: yours is saved on top of theirs, or theirs stays. The FHIR checks and the path picker use the project's FHIR definitions, which the API builds from the project's FHIR version and IG packages and serves to its members (the first time, it downloads the core package from packages.fhir.org). The production build works the same way.

**Source** on an open project lists its tables. **Import a data file** creates a new table from a CSV, TSV or Excel file, either a data file (one column per variable, the names in a header row) or a dictionary (one row per variable):

1. **File.** Choose the file, and the sheet of a workbook. The file is read in your browser and never uploaded.
2. **Structure.** Choose the file type, and check the encoding and the delimiter of a text file, the header row and the rows to skip after it (a row of units, for example), with a preview of the file. **Reuse the settings of** an earlier table to start from its import settings, for example for another sheet of the same workbook.
3. **Review** (data file). Name the table and, for each column, check its name and type. The type is inferred only when every value fits it: integer, decimal (with a point or a comma), date and date-time (with their format), boolean (`true`/`false`, `yes`/`no`), or string. A header with outer spaces or line breaks becomes a tidier name, and the header stays as the original name the data file uses. Duplicate or missing names, and date-times with a time but no time zone for the table, must be fixed before the table is created. A column without a header is left out.

For a **dictionary**, a step before the review gives each column of the file a role: variable name, label, description, type, value label, value code, section, or ignore. The roles are proposed from the headers. Rows without a variable name are the allowed values of the variable above (or are ignored, if you choose so), and rows with only a label are sections; a section column works too. The preview shows what each row becomes. The review then shows the result (variables, sections, allowed values) and the warnings, each with its fix:

- **Type rules** translate the file's types into workbench types (`list, single choice` → categorical, `yes/no` → categorical, `number` → decimal, …). A type the workbench does not know needs a rule, and a variable without a type needs one chosen.
- **Values without a code**, such as `Female` and `Male`: use the label as the code, or leave them out.
- **Multiple choices**: choose how several values are written in one cell of the data (`1,3,5`).
- Names with outer spaces are tidied, and the original stays as the alias of the data. Default values of a variable that is not categorical (`kg (if unknown write NA)`) are left out, and a code repeated within a variable is kept once.

Errors must be fixed before the table is created; warnings are for you to read. The roles, type rules and other settings are saved with the table as its import profile.

A **code table** has one row per allowed value of a column, such as MIMIC-IV `d_labitems` (`itemid`, `label`, …). It does not create a table: the **Codes** step takes the column of the codes, the column of the labels and, optionally, a column of code systems, and the column of the project that gets them as allowed values (proposed when one has the code column's name, such as `itemid`). Values the column already has are kept and updated, or replaced. A column that is not categorical becomes categorical. **Also create a draft value map** adds a value map from each code to the same code in a code system (a system column, or one URL for all), with the label as the display, ready to review. The codes are listed in a scrolling list that stays fast with thousands of rows.

Only the structure becomes part of the project (names, types, formats, the dictionary's labels, descriptions, sections and allowed values, and the import settings), never a data row.

A project can have several tables (B11), such as patients, stays and events (MOTU) or MIMIC-IV `patients`, `admissions` and `labevents`: each data file imported becomes one more table, with its own column dictionary. In the review step of a data file, give the table a **Description** (what one row is) and tick the columns of its **row key**, the columns that identify a row, such as the patient id and the admission date. Resource ids are made from the row key, and other tables link to the table through it. The wizard checks the key on the rows of the file and says how many rows have a blank key or repeat an earlier row's key, without showing a value.

The list of tables shows each table's description and row key. The **⋯** menu of a table:

- **Properties**: its name, description and row key. Columns already in the key keep their place, new ones follow in the table's order; the dialog warns when the key changes, because the ids of the resources made from the table change with it. Mapping rows, roles and relations refer to a table by id, so a new name keeps them working.
- **Delete**: the table goes with its columns; the dialog says how many mapping rows, roles and relations use it, and those report an error until you fix them. A project keeps at least one table.

**Relations between tables**, under the list of tables, say which columns of one table point at the key of another: each stay of `HospitalStay` points to its patient in `MotuPatient` through `AnonymousID`. A reference from a role of one table to a role of another goes through a relation, which rebuilds the target's id from the columns of the table that points. **Add a relation** (with at least two tables) asks for:

- the **table that points** and the **table pointed to**;
- the **paired columns**: each column of the table that points next to a column of the table pointed to. The row key of the table pointed to is proposed, each key column paired with the column of the same name when there is one; **+ Column pair** adds a pair and **×** removes one;
- the **rows**: many to one (several stays of one patient, the default) or one to one.

A pair needs a column on both sides, of the same type (an integer `7` and a text `007` would never match), and a column is paired once; a relation already in the project is refused. The dialog warns when a role of the table pointed to makes its ids from a column the relation does not pair: a reference to that role through the relation reports an error (`ID_RULE_NOT_REACHABLE`). The list shows each relation's tables and columns and how many references use it. Its **⋯** menu edits the relation (the dialog says how many references the change applies to) or deletes it; references that used a deleted relation stay and report an error until another relation is chosen.

**Columns** on a table opens its column dictionary: every column with its label, type, section, semantic description and number of allowed values. Columns without a description are counted and flagged: the description explains the clinical meaning of the field, and is what the future AI assistant will read. The table's time zone for date-times is set here too. **Edit** on a column changes:

- its type, with the fields that go with it: the date format of a date or date-time (`dd/MM/yyyy`; empty means ISO), the time zone of a date-time (empty means the table's), the decimal separator of a decimal, and how several values of a multiple choice are written in one cell;
- its label, section and semantic description, and its missing values (such as `NA` or `-1`);
- its allowed values: code, label and description of each, added one by one, removed, or pasted as `1, yes | 0, no` (or one value per line, code and label separated by a comma or a tab), added to the values there or replacing them.

A change that would leave the column invalid (a date format without `yyyy`, an unknown time zone, two values with the same code) is shown and cannot be saved. Viewers and reviewers see the dictionary but cannot change it.

The same page is the table's **source editor** (B6): variables are grouped by section, with their allowed values, their origin (imported or created by hand) and how many mapping rows or roles use them, and **Search variables** filters them by name or label. **+ Variable** creates a variable from scratch, **+ Section** adds a section, and **Rename** on a section header renames it. The **⋯** menu of a variable:

- **Rename**: the name the data file uses stays as the variable's alias, which the exported FML reads; the dialog says how many mapping rows or roles use the variable (they keep working, because they refer to it by id).
- **Move to section**, and **Duplicate** (a copy created by hand).
- **Merge with the variable above / below**: for two entries that describe the same column of the data. One is kept, with the allowed values of both, its empty label or description filled from the other; every mapping row, role, relation and row key that used the other now uses it, and the other is deleted.
- **Split into several variables**: for an entry that is really several columns of the data. Each new column, named in the dialog, gets the entry's type, allowed values, section and description; the entry stays, with its mapping rows.
- **Delete**: the dialog says what uses the variable; those mapping rows or roles report an error until you fix them.

**FHIR packages** on a project in the list shows its IG packages and whether its FHIR definitions are ready, or which package could not be used. An owner can add a package from packages.fhir.org (`name#version`), upload one as a `.tgz` file (used by that project only, at most 50 MB), and remove a package.

## Open and save

- **Open** a project file with the button, or drop it on the page. Only project files (`.json`) are opened. Data files are never opened or read here: a file with another name is refused before it is read.
- A file in an older format is migrated on opening, and saved in the current format.
- **Saving** depends on the browser:
  - In Chrome and Edge, the file you opened is rewritten after every change. If another program changed it in the meantime, the change is refused and you are asked to open it again.
  - In other browsers, the changes stay in the page until you **download** the project. Closing the tab with unsaved changes asks first.
- A change is refused only when the project would not match the schema. Integrity and FHIR errors are shown, and block the export as in the command line, but they never stop you from saving work in progress.
- Nothing is kept in the browser's storage: the project lives only in the page and in your file.

## The mapping grid

Once a project is open, the mapping grid shows one table at a time; a project with several tables has a switcher above the grid. Each line is a mapping row, and each column of the table that no row reads yet has an empty line, so every column is on screen. Rows without a column (constants and references) come last.

| Column                   | Shows                                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| ID                       | The row code (`R-031`)                                                                    |
| Source variable, Type    | The column the row reads                                                                  |
| Role                     | The role it writes to, as `Type[n] · label`                                               |
| Element                  | The path in the role (`valueQuantity`, `component[nrs].valueInteger`)                     |
| Transform, Values / code | The transform, and a summary: the value map, the unit, the code system or the target role |
| Status                   | The review status, as a coloured chip (approved green, to review orange)                  |
| 💬                       | How many comments the row has (signed-in app)                                             |

Above the grid, counters give the rows approved and to review and the errors and warnings of the project. The row of the active cell has a detail panel beside the grid: its column with label and type, role, element, transform, values, status and notes, and, in the signed-in app, its comments, with a box to add one. Replies, resolving and deleting are in the **Comments** tab.

**Path picker.** Enter (or a double-click) on an Element cell opens the element tree of the row's role, from the FHIR definitions written by `cindermed fhir-index`: each element with its cardinality and types, choice elements under their concrete names (`valueQuantity`, `valueCodeableConcept`). Up and Down move, Right opens an element, Left closes it, Enter chooses; the search box finds elements by name among those opened (backbone elements such as `component` are always opened, datatypes such as `HumanName` when you open them). F2 types the path by hand instead, and so does the cell when there are no definitions. A row needs its role before the picker can open. The picker also checks each element against the row's column and transform, with the same type rules as the checks below. An element the row can never be written to is greyed and cannot be chosen, and the reason shows under the tree (a `boolean` column on `Patient.name`, a HumanName). An element that needs another transform can be chosen, and the picker names it: a conversion, a value map, a quantity or a coding, set in the Transform cell afterwards. A new row starts as a copy, so its element is checked against every transform its column can take; once you choose a transform, only that one counts.

**Named slices.** Without a slice, every row that writes to a repeating element such as `component` writes into the same repetition. To write several, give each one a name: select the repeating element in the picker and choose "Name a repetition of component". The form asks for:

- the **name**: letters, digits and `-`, starting with a letter (`nrs` gives `component[nrs]`);
- the child that **tells the repetitions apart**, `code` when the element has one;
- its **fixed value**: a code system and code (and an optional display) for a code, or a value of the child's type. A code typed here is saved as entered by hand (`manual`), not checked against a terminology server.

The new slice is saved in the role and shows open under its element, ready for a child such as `component[nrs].valueInteger`. The resource gets the repetition only when one of its rows has a value.

**Transforms.** Enter, F2 or a double-click on a Transform or Values cell opens the row's transform:

| Transform     | What it writes                                                                                                                                                                                                                                                                                                                               |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Copy          | The column's value as it is; its type must fit the element                                                                                                                                                                                                                                                                                   |
| Conversion    | The value converted: integer to decimal, date to dateTime, any type to string; for dates, the format in the data file (`dd/MM/yyyy`), taken from the column when it has one                                                                                                                                                                  |
| Value map     | Each value as a code, a coding or true/false, through one of the project's value maps                                                                                                                                                                                                                                                        |
| Quantity      | The number with a fixed UCUM unit (`kg`, `mm[Hg]`), with the unit read from another column and turned into UCUM by a value map, or with the unit text of another column copied as it is (optionally also as the code of a code system you give)                                                                                              |
| Coding        | The column's value as a code of one code system, written as a Coding or a CodeableConcept, with the display from another column if you choose one                                                                                                                                                                                            |
| Concatenation | The values of several columns of the same table joined into one text, in the order you tick them, with a separator (a space by default). Empty columns are skipped; when all are empty, nothing is written. The columns are text, categories, integers or decimals (a decimal keeps its digits: `1.50`); the element is a string or markdown |

A row of a multiple-choice column can also write **one repetition per selected value** (`repeat`), for a repeating element such as `Procedure.bodySite`. **Add constant row** writes the same value in every resource of a role, with no column: choose the role, the element and the value's type and value. A code typed by hand is saved as `manual`. Value maps are edited in the **Value maps** tab (below).

**Shared maps** (E5). One map can serve several columns, such as yes/no/unknown on every question of a form. In the transform editor, the maps that cover every allowed value of the row's column come first, and each says how it fits: **covers every value**, **2 values missing** or **2 values not in the column**. The chosen map shows the other rows that share it, since a change to it applies to all of them, and the values of this column it has no entry for. **New value map…** makes a map for the row's column (or, for a quantity, for its unit column) with one entry per allowed value and a free name such as `condOsteoporosisYnCodes`; once saved, the row uses it.

**Add reference row** (F1) points an element of a role to another role, such as `Observation.hasMember` to another Observation, or a fall to the stay it happened in. Choose the role, the Reference element (typed, or with **Choose…** in the path picker) and the role it points to. With the FHIR definitions, only the roles whose type the element allows are offered (its `targetProfile`). Without them every role is offered, marked **target not checked**, and validation checks it. A role of another table needs a **relation** (declared in the Source tab): the target's id is rebuilt from the columns of this table that the relation pairs with the target's id rule. The only relation that provides every column of that id rule is proposed; one that misses a column is refused. A reference also needs an id rule on both roles. When the role's id doesn't include the target's id columns, the dialog warns that one resource could point to different targets (F3), but the row can be saved. Enter on the Values or Transform cell of a reference row opens the same dialog. An automatic reference saved there becomes a row written by hand, which the context no longer changes.

**Filters and bulk actions.** Above the grid, three filters show only the rows with a review **status**, a **role** or a **section** (or none of them); they combine, and "Clear filters" shows every line again. To change several rows at once, select them: Space on a row, Ctrl-click (Cmd-click on a Mac) to add or remove one, Shift-click for the rows in between, or "Select all shown" for every row the filters leave. "Set role…", "Set status…" and "Set value map…" then write all the selected rows in one change: all of them are saved, or none. "Set value map…" is refused, and nothing changes, when a selected row has no column or reads a column that is not categorical, multiple-choice or boolean. A new filter clears the selection, so a bulk action only writes rows on screen.

**Groups.** The switch above the grid groups the rows **by section** of the source table (the columns' sections, in their order) or **by role** (the role each row writes to). Rows with no section or no role come last, under "No section" or "No role"; a table without sections is one list when grouped by section. A group's header shows how many rows it holds; Enter or a click on it closes and opens it.

The grid works from the keyboard, as a spreadsheet: arrows or Tab to move, Enter (or F2) to edit, Enter again to save and go down, Esc to cancel. **Role** and **Element** are edited in their cells; **Transform** and **Values / code** open the transform editor, except on a value map row, where **Values / code** opens its value map. On an empty line, the new row is saved once it has both a role and an element. A value the project cannot take (for example an element that is not a path) stays in its cell, in red, with the reason.

## Checks while you map

After every change the project is checked again, with the same rules as [`cindermed validate`](/workbench/reference/cli/#cindermed-validate): schema, integrity and quality, then the FHIR checks (paths, types, bindings, references, cardinality) when the definitions are there. The checks run in the background, and an older check never colours the cells after a newer change.

- Above the grid, the number of errors and warnings, and whether the FHIR checks ran. Without definitions, it says how to write them with `cindermed fhir-index`.
- In the grid, a cell with an error is red and a cell with a warning is yellow. For example a `boolean` column copied to `Patient.name`, a HumanName, makes the Element cell red.
- **Details bar.** Under the grid, a bar shows every finding of the selected cell: its severity, code and message. It follows the selection, with the mouse and the keyboard, and screen readers read it as the cell's description. Pointing at a cell shows the same in a tooltip.
- **One-click fix.** When a column needs a transform to fit its element (`TYPE_NEEDS_TRANSFORM`), the details bar offers it. **Convert to string** sets the conversion at once, for example for an `integer` column on a `string` element. **Use value map …** sets the only value map whose target is the element's type, for example a `boolean` column on `valueCodeableConcept`, with one repetition per value for a multiple-choice column. With no such map or several, **Choose a value map…** opens the transform editor on **Value map** with those maps first, or makes a new one with that target. **Use the quantity transform…** opens the editor to choose the unit. The fix is saved like any other change, and the cell is checked again.
- **All findings.** "Show all findings" in the summary lists every finding with its code, message, row and column. Choosing one selects its cell, switching table or opening its group when needed. Findings that belong to no cell (for example a role no row uses) are listed too.
- Errors block the export, as on the command line, but never stop you from saving.

## Roles

The **Roles** tab lists the project's roles: the FHIR resources made from each record, such as `Patient[0]` or `Observation[1]`. A new project from `cindermed init` has none, so this is where mapping starts.

- **Add role** asks for the resource type, the index (the next free one for that type), a label, an optional profile, a description and the table. With the project's FHIR definitions loaded, the type is chosen from the resource types of its FHIR version, and the profile from the profiles of that type in the project's packages (empty means the base resource); a type the version does not have is refused. Without definitions both are typed, and validation checks them. A new role makes one resource per record.
- The list shows each role's type and profile, table, how many resources it makes (`1 per row`, `1 per patient_id + encounter_fo`), when it is created (as the mapping table writes it, or `always`), id rule, named slices and rows. **Filter roles** narrows the list by name, label, description or table.
- **Id rule.** A role gets a default id rule: its name (`observation1`) and the table's row key columns, so two roles of the same table get different ids. A table without a row key (as `cindermed init` writes it) gives no id rule yet. While the id rule is the default one, it follows the role's type, index and table when they change.
- **Delete** asks first, and says how many rows use the role. Those rows stay, with an error, until you give them another role.
- **Named slices.** Each role lists its named slices (`component[nrs]`); pointing at one shows its fixed value. The cross on a slice deletes it, after saying how many rows write to it. Those rows stay, with an error, until you change their paths. Slices are added from the path picker.
- **Reference graph** (screen 6), under the list: each role is a box coloured by its table, and each reference row an arrow labelled with its element. Arrows are dashed when automatic, and an arrow to another table names its relation. A role comes after the roles it points to: Patient first, then the Encounter, then the Observations. A role with no reference in or out has an orange dashed border. A click on a box, or Enter on it, opens the role. The graph is drawn from the project, so it follows every change in the grid and the roles.

The role dialog also sets how the role behaves:

- **How many resources** (C2): **1 per row**, or **1 per group of key columns**: one resource for each combination of the ticked columns, such as patient + visit date, even when several rows share it. A new group starts from the table's row key. A role that makes one resource per selected value of a multiple-choice column (V2) keeps it as it is.
- **Context** (C3): the **Patient** and **Encounter** roles the role belongs to. A new role gets the only Patient role, and the only Encounter role, when there is exactly one, until you choose another.
- **Automatic references** (F2, F3): the context fills the role's `subject` (or `patient`) and `encounter` with reference rows marked **automatic**, saved with the role. The dialog lists them before saving, or says why one is not made:
  - the resource has no such element;
  - a row already writes it;
  - no relation, or several, lead to a target in another table;
  - the role's id doesn't say which target it belongs to. A Condition made once per patient (id from `patient_id`) gets no reference to a visit (id from `patient_id` + `encounter_fo`), while a per-visit Observation does.

  Changing a role's context moves or removes its automatic rows; rows written by hand are never changed. The FHIR definitions tell which elements to fill: without them no automatic reference is made (ADR-0032).

- **Create when** (C4): no rule means always (unless a value's action skips the resource). Each rule takes a column of the role's table and an operator: is not empty, is empty, is, is not, is one of, is none of. The values of a categorical column are offered as choices; others are typed (one per line for "is one of"). Several rules are joined by **all rules** or **any rule**. A condition the guide cannot show, such as a nested group or a FHIRPath expression, is kept as it is and shown in words, until you replace it.

- **Fixed values** (C5): constant elements of every resource of the role, such as `status = final` or the concept `code`. Each takes an element (typed, or chosen with **Choose…** in the path picker when the FHIR definitions are loaded), a value type and a value, as a constant row's. A code typed here shows **not checked**: it is saved as entered by hand until the terminology checks (module 8). A quantity is kept as it is.
- **Id rule** (C6): stable ids, the same every time the data is converted, so resources are not duplicated. The fixed text comes first, then the key columns in order, joined by the separator. **Hashed** turns the column values into one SHA-256 piece of the given length (16–40 characters); **readable** keeps the values themselves, with every other character replaced by `-`, so use it only for values that do not identify a patient. The preview shows the shape of the ids and their length, never a data value; ids longer than 64 characters, characters FHIR ids do not allow, and columns of another table are refused. A new role's id rule is the default one (the role's name, then the table's row key, hashed) and follows its type, index and table until you change it.

A rule on a column of another table, a missing value, an empty group, a repeated element or an id rule that breaks these limits is shown and stops the save. Fixed values and id rules that you do not change are saved back exactly as they were.

## Value maps

The **Value maps** tab lists the project's value maps: each turns the values of a column into FHIR codes, with its target, number of entries and the rows that use it. Enter (or a double-click) on the **Values / code** cell of a value map row opens the same editor.

- **New value map** asks for a name (a lowercase letter, then letters and digits: `painLevel`; two maps cannot share a name, whatever the case), the **target** (CodeableConcept, Coding, code, boolean or Quantity unit) and a description. **Entries from column** proposes one entry for each allowed value of a column, with its label; otherwise the map starts with one empty entry.
- Each **entry** takes a source value, an optional label and an action (E6): **use the code**, **skip the resource** (the role's resource is not made for that value), **set other elements** instead of a code, or **leave out the element** (treated as a missing value). A code needs its code system (a URL or URN, such as `http://snomed.info/sct`), the code and an optional display; a `code` target takes a value, a `boolean` target true or false.
- **Set other elements** opens the elements the value writes, each with a typed value as a constant's: for example `status = cancelled` for a value that means the test was not done. An entry that uses a code can **also set** elements, written with the code. Only top-level elements of the resource of each row that uses the map can be set (`status`, `priority`), not `code.text` or a slice. A unit (Quantity unit target) does not set other elements.
- The editor shows which rows use the map, and the allowed values of their columns that have no entry yet: **Add the missing values** adds them, with their labels, to give them codes; **Mark them absent** adds them as **leave out the element** (E1b), which completes the map in one step. A source value that is not an allowed value of those columns is marked. An empty, repeated or incomplete entry is shown in red and stops the save.
- **Import entries…** (E1b) reads a CSV, TSV or Excel file with one row per source value and the headers in the first row, such as a code table with `itemid`, `label` and `loinc`. Choose the column of each part (source value, label, code system, code, display, action; proposed from the headers), or one code system for every row. The action column takes `use` (or empty), `skip` or `absent`. **Merge** replaces the entries with the same source value and adds the new ones; **Replace** keeps only the file's entries. The dialog says how many entries it adds, changes and keeps, previews the first ones, and lists the rows that stop it (no source value, an unknown action, a missing code or code system) and the source values repeated with different content; identical repeated rows count once. The entries go into the map, which is saved when you save it. Imported codes are saved without a check status, not as `manual`, until a terminology server checks them.
- **Filter entries** finds entries by value, label, code or display; **Only entries to fix** shows the ones marked. The list scrolls quickly even with thousands of entries.
- **Search codes** (E2, the signed-in app only) appears on the right of a map with a coding target when the server has a terminology service. Select an entry (click one of its fields), search a text or a code (at least 2 characters) in a system the server serves, and **Assign** a result: it fills the entry's code system, code and display, and sets its action to **use the code**. A code chosen this way is not saved as `manual`: the server checks it. The search runs on the server, which keeps the keys; the local mode has no search, and codes of other systems are typed by hand.
- In the signed-in app the server checks every new or changed code of a system it serves (for now LOINC) when the map is saved, and fills an empty display and the version from the terminology server. A mark after each saved code shows the result: **✓** verified, **≠** the display is not the server's (a warning; hover to see the server's display), **✕** the server has no such code (an error that blocks the export), **✎** entered by hand, **?** not checked yet. Unchanged codes keep their result. If the terminology server is down or slow, the map is still saved and the code stays unchecked until it is saved again.
- A code typed or changed here is saved as `manual`: entered by hand, not checked by a terminology server. Entries you do not change are saved back exactly as they were, with their checks. Values are saved trimmed, in canonical form.
- A map used by several rows says so in the editor: a change applies to all of them.
- **Delete** asks first, and says how many rows use the map. Those rows stay, with an error, until they use another map.

## Export (signed-in app)

The **Export** tab of the signed-in app runs everything on the server. The local mode has no Export tab: export a project file with `cindermed export` and `cindermed mapping-table` (see the [CLI reference](/workbench/reference/cli/)).

- **Validation** lists every finding of the server's full validation, FHIR checks included. Click a finding to open its cell in the grid; **Check again** runs it after a change made elsewhere.
- **FML verification** generates the map of every table and checks it against the official FML grammar, without downloading anything. It lists the maps and the roles each one creates, or the errors that block them. **Package version** sets the version written in the package (for example `1.0.0`); left empty, it is an automatic development version.
- **Downloads**:
  - **FML package**: maps (FML and JSON), logical models, normalization specifications, ConceptMaps and the manifest in one zip. It is blocked while the project has errors.
  - **Mapping table**: as CSV (a zip of four files, with a comma, semicolon or tab delimiter) or as one Excel workbook. It is written even when the project has findings; each line lists its own in the Issues column.
  - **Project file**: the complete project as JSON, to import again or keep in git.

- **FML view** (owners and engineers): after a verification, the generated map of each table, read only, with line numbers and highlighting. Each run of lines a mapping row wrote starts with the row's code: click it to show the row in the grid. The other way, **Show its FML** in a row's details opens the Export tab, verifies, and highlights that row's rules.

Viewers see the validation only; every other role may verify and export.

## Smoke test in a browser

A Playwright test checks the local mode end to end in Chromium: it writes the real FHIR R4 definitions of the Metastra example, starts the development server on `127.0.0.1`, opens Metastra, breaks a path and expects the cell to turn red with `PATH_NOT_FOUND` in the details bar, and no error in the browser console. It runs in CI ("E2E (local mode)"); to run it on your computer:

```bash
pnpm -r build
pnpm --filter @cindermed/web exec playwright install --only-shell chromium   # once: about 130 MB in ~/.cache/ms-playwright
pnpm --filter @cindermed/web e2e   # E2E_PORT=5191 to run next to an open pnpm dev
```
