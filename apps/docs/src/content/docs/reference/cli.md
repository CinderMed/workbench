---
title: Command line
description: The cindermed command, its subcommands and their exit codes.
---

`cindermed` checks project files and writes their export packages and mapping tables from a terminal or a CI job, without the web app.

## Run it from the repository

The command is not published to npm yet. Build the packages once, then run it with pnpm from the repository root:

```bash
pnpm install
pnpm -r build
pnpm cindermed validate fixtures/fml-examples/motu/project.json
```

Relative paths are resolved from the repository root.

## `cindermed validate`

```text
cindermed validate <project.json> [--format text|json]
                   [--offline] [--fhir-cache <folder>] [--no-fhir]
```

Reads a [project file](/workbench/reference/project-file/) and runs four levels of project validation:

1. **Schema**: the file matches the project JSON Schema.
2. **Integrity**: the nine rules the schema cannot express (unique ids, internal references, `via` relations, value map values, resource id length, `repeat`, allowed values that fit the column type). They run only when the schema check passes.
3. **FHIR**: the project against the FHIR definitions of its version (R4 4.0.1 or R5 5.0.0) and of the packages it lists. It runs only when the schema check passes. It checks:
   - every role's resource type and profile;
   - every path the project writes (mapping rows, fixed values, elements set by value maps, declared slices and their discriminators), in the role's resource or profile:
     - `PATH_NOT_FOUND`: no such element;
     - `CHOICE_TYPE_REQUIRED`: `value` instead of `valueQuantity`;
     - `SLICE_NOT_REPEATING`: a named slice on an element that does not repeat;
     - `EXTENSION_NOT_SUPPORTED`;
     - `PATH_PROHIBITED`: an element the profile forbids;
   - that `repeat: eachValue` writes to a repeating element (`REPEAT_TARGET_NOT_REPEATING`);
   - that each row's transform produces a value of the element's type (type compatibility). For example, a `boolean` column copied to `Patient.name`, a HumanName, is a `COMPLEX_TARGET` error; on `Patient.active`, a boolean, it is valid. The codes are:
     - `TYPE_MISMATCH`;
     - `TYPE_NEEDS_TRANSFORM`: the message names the transform, such as a value map or the quantity transform;
     - `COMPLEX_TARGET`: the message lists the elements that fit;
     - `TYPE_PRECISION`: a warning, for a value that may be out of range or badly formatted.

   - that every code written to a code, Coding or CodeableConcept element with a binding is in its ValueSet (`BINDING_VIOLATION`). A required binding gives an error, an extensible or preferred one a warning. A required ValueSet that cannot be expanded from the FHIR packages gives a "binding not checked" warning. The codes checked are value-map targets, constants, fixed values and the allowed values of a categorical column that is copied.

   - references (F4):
     - `REF_TARGET_NOT_ALLOWED`: an error when the element does not allow the target role's type, for example a Condition about a Practitioner;
     - `REFERENCE_REQUIRED_MISSING`: a warning when a required reference, such as `Condition.subject`, is not written;
     - `ROLE_ORPHAN`: a warning when a role is linked to no other role.

   - cardinality:
     - `CARDINALITY_MISMATCH`: an error when a multiple-choice column is written without `repeat: eachValue`;
     - `DUPLICATE_TARGET`: a warning when two rows write the same single-valued element and their conditions are not recognised as exclusive. Only conditions on the same column are recognised: different values, or a value against none. Check the others by hand.

   - profile slices: `SLICE_NAME_UNUSABLE`, a warning when a role's profile requires a slice whose name cannot be written in a project path (letters, digits and `-`, starting with a letter).

4. **Quality**: warnings that do not make the project invalid. The first one is `ALLOWED_VALUES_MISSING`: a `categorical` or `multipleChoice` column without allowed values, whose values will not be checked during conversion. It also runs only when the schema check passes.

A valid project prints one line:

```text
$ pnpm cindermed validate fixtures/fml-examples/metastra/project.json
fixtures/fml-examples/metastra/project.json: valid (format 1.4.0)
```

An invalid project lists one line per problem: severity, code, object kind and id, field inside the object, and the message.

```text
broken.json: 1 error
  error DUPLICATE_ROW_CODE mapping map_02 (code): row code R-001 is already used by map_01
```

The codes are stable, so scripts can rely on them. A path that does not exist in the role's resource:

```text
typo.json: 1 error
  error PATH_NOT_FOUND mapping map_0002 (path): R-002: Observation.valueBooleen: valueBooleen is not an element of Observation
```

### FHIR packages

The FHIR checks read the core package of the project's FHIR version (`hl7.fhir.r4.core` 4.0.1 or `hl7.fhir.r5.core` 5.0.0) and the packages in `project.packages`, with their dependencies.

- **Where they come from.** They are read from the FHIR package cache, `~/.fhir/packages`, the folder the HL7 validator and other FHIR tools share. A package that is not there is downloaded once from packages.fhir.org (about 13 MB for R4, 17 MB for R5) and checked against its checksum.
- **`--offline`.** Never downloads: a package missing from the cache stops the command with exit code 2.
- **`--fhir-cache <folder>`.** Uses another cache, for example one prepared for a CI job or a machine without internet access.
- **`--no-fhir`.** Skips the FHIR checks and says so in the output. The project is then checked by the schema, integrity and quality levels only.

### JSON output

`--format json` prints a report for scripts:

```json
{
  "file": "fixtures/fml-examples/motu/project.json",
  "valid": true,
  "formatVersion": "1.6.0",
  "fhir": { "checks": "done", "packages": ["hl7.fhir.r4.core#4.0.1"] },
  "results": []
}
```

Each item of `results` has the fields `severity`, `code`, `objectKind`, `id`, `field` and `message`. `fhir.checks` is `done`, `skipped` (`--no-fhir`) or `not run` (the schema check failed), and `fhir.packages` lists the packages the checks read. The report also has `migratedFrom` when the file was written in an older format.

## `cindermed export`

```text
cindermed export <project.json> [--out <file.zip|folder>] [--package-version <x.y.z>]
                 [--created-at <date-time>] [--format text|json]
                 [--offline] [--fhir-cache <folder>]
```

The project is validated first, the FHIR level included: any error blocks the export and nothing is written. The FHIR packages are loaded as for [`validate`](#fhir-packages), with the same options. The export always needs them, because the map is written from the FHIR definitions (element names and choice types): there is no `--no-fhir`, and when the packages cannot be loaded the export stops with the reason.

Writes the export package of a project: everything a conversion tool needs to turn the data files into FHIR, without the workbench.

| File                                          | Content                                                                                  |
| --------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `project.json`                                | The project, without reviews, comments, authors, provenance and other collaboration data |
| `<Table>.map` and `StructureMap-<Table>.json` | The FHIR Mapping Language map of each table, as text and as a StructureMap resource      |
| `StructureDefinition-<Table>Row.json`         | The logical model of the normalized row the map reads                                    |
| `normalization-<Table>.json`                  | How to turn each row of the data file into that normalized row                           |
| `ConceptMap-<name>.json`                      | One per value map, as documentation (value maps to `true`/`false` have none)             |
| `schemas/`                                    | The three JSON Schemas the files above refer to                                          |
| `manifest.json`                               | Tables, load order, versions, the grammar check result and the SHA-256 of every file     |

The project is validated first, as `validate` does. Every map is then checked against the official FHIR Mapping Language grammar. If there is any error, nothing is written and the errors are listed as with `validate`.

```text
$ pnpm cindermed export fixtures/fml-examples/motu/project.json --package-version 0.1.0 --out motu.zip
fixtures/fml-examples/motu/project.json: exported motu-mapping 0.1.0 to motu.zip (18 files)
```

- `--out`: a path ending in `.zip` writes a zip; any other path writes the files into that folder. Without `--out`, the zip is `<name>-mapping-<version>.zip` in the current folder.
- `--package-version`: the version of the package, also written into the logical models and ConceptMaps. Without it, the version is `0.0.0-dev.` followed by 12 characters of the project file's SHA-256, so two different projects never share a version.
- `--created-at`: the date of the package, ISO 8601 with a time zone (for example `2026-11-12T00:00:00Z`). Without it, the current time is used.

The same project, version and date always give the same zip, byte for byte, on any machine.

### JSON output

`--format json` prints `file`, `ok`, `out`, `package` (name, version, date, generator), the list of `files` and the `warnings`. A blocked export prints `ok: false` and the `results`.

## `cindermed mapping-table`

```text
cindermed mapping-table <project.json> [--format xlsx|csv] [--delimiter <char>]
                        [--out <file.xlsx|folder>] [--created-at <date-time>]
```

Writes the mapping table of a project, a flat view for documentation and review, in the style of Table 1 of the MOTU paper. It has four sheets:

| Sheet      | One line per                                                                                                                                         |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mapping    | Mapping row: column, role, element, transform, condition, notes and review status                                                                    |
| Value maps | Entry of every value map, including maps to `true`/`false`: target, code verification, action                                                        |
| Roles      | Role: description, how many resources, when they are created, id rule, fixed values and their verification                                           |
| Columns    | Source column: description, type, formats (with the time zone of a date-time column), allowed and missing values, and the rows and roles that use it |

The table shows review statuses and notes, but not who reviewed, the comments or where an object came from.

```text
$ pnpm cindermed mapping-table fixtures/fml-examples/metastra/project.json
fixtures/fml-examples/metastra/project.json: wrote the mapping table to metastra-mapping-table.xlsx
   16 Mapping
   17 Value maps
    6 Roles
   11 Columns
```

- `--format xlsx` (the default) writes one workbook. **For Excel, use XLSX**: it opens with the right characters and columns whatever the language settings.
- `--format csv` writes one file per sheet into a folder (`mapping.csv`, `value-maps.csv`, `roles.csv`, `columns.csv`). The files are UTF-8 with a byte order mark and Windows line ends. The delimiter is a comma; use `--delimiter ";"` for Excel set to Italian or another language whose list separator is `;`. A cell that a spreadsheet would read as a formula (starting with `=`, `+`, `@`, or `-` not followed by a digit) starts with `'`.
- `--out`: the workbook or folder to write. Without it: `<name>-mapping-table.xlsx`, or the folder `<name>-mapping-table`.
- `--created-at`: the document date of the workbook; without it, the current time. The same project and date give the same file, byte for byte.

The project must match the schema. A project with integrity errors or quality warnings still gets its table, because the table helps to review exactly those projects; the findings are listed after the summary, and each sheet's last column, **Issues**, lists the result codes of its line with their severity, such as `DANGLING_REFERENCE (error); DUPLICATE_ROW_CODE (error)`:

- Mapping, Roles and Columns: the results on that mapping row, role or column. A result on a whole table, such as a row key naming a missing column, is on the table's first line in Columns, marked `table`.
- Value maps: a result on an entry (such as a source value the column does not allow) is on that entry's line; a result on the whole map is on each of its lines.
- Results on the project, the relations between tables or the sections have no line; they are in the list after the summary.

The column holds codes only, never the messages, which may quote values of the project. The findings are those of `validate --no-fhir`: the mapping table does not load the FHIR definitions.

## `cindermed fhir-index`

```text
cindermed fhir-index <project.json> --out <folder> [--offline] [--fhir-cache <folder>]
```

Writes the compact FHIR definition index of the project's FHIR version and packages into a folder: `index.json` and one small document per type, profile and bound ValueSet. The web app's [local mode](/workbench/reference/local-mode/) reads it from `apps/web/.fhir-index`. The packages come from the shared cache, as for `validate`.

```text
$ pnpm cindermed fhir-index fixtures/fml-examples/metastra/project.json --out apps/web/.fhir-index
fixtures/fml-examples/metastra/project.json: wrote the FHIR 4.0.1 definition index to apps/web/.fhir-index (574 documents; hl7.fhir.r4.core#4.0.1)
```

## `cindermed init`

```text
cindermed init <data.csv> --fhir-version 4.0.1|5.0.0 --canonical-base <url>
               [--delimiter <char>] [--encoding <name>] [--header-row <n>]
               [--name <name>] [--table <name>] [--out <project.json>] [--infer]
```

Writes an empty project from the header of a data file: one table whose columns are the header's names, every column `string`, and no roles, rows or value maps. It is the starting point for the mapping grid. Column types, descriptions and allowed values come from the dictionary (module 5) or are set by hand, never from the data.

```text
$ pnpm cindermed init fixtures/fml-examples/metastra/test-data/sample-row.csv \
    --fhir-version 4.0.1 --canonical-base https://cindermed.org/fhir/metastra --out metastra.json
fixtures/fml-examples/metastra/test-data/sample-row.csv: wrote metastra.json: table sample-row, 11 columns, all string
```

- Reading the file: `--delimiter` (default `,`), `--encoding` (`utf-8`, the default, `utf-8-bom`, `windows-1252` or `iso-8859-1`) and `--header-row` (the header is the n-th non-empty record; default 1). Italian files often use `;` and windows-1252. The file is read as the normalizer reads it: empty records are skipped, and names are trimmed.
- Without `--infer`, only the header is read.
- An empty or duplicate header is an error, with the column positions; nothing is written. Characters that are not valid in the encoding are an error that suggests `--encoding`.
- Column ids are `col_<name>`, with other characters turned into `_`; the table is named after the file unless `--table` is given, and the project after the table unless `--name` is given.
- `--out`: the project file; without it, `<table>.project.json`. An existing file is never overwritten.
- `--infer` also reads the data rows and writes a type report next to the project (`<out>.types.json`). For each column it gives the suggested type (the most specific one that every non-empty cell converts to: integer, decimal with `.` or `,`, boolean, date or date-time in ISO or day-first forms, otherwise string), the number of empty cells, and for every type the number of cells that do not convert. The report holds **counts only, never a cell value**, and the project is not changed: its columns stay `string`.

## Exit codes

| Code | Meaning                                                                                                                            |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 0    | The project is valid (`validate`), or the package, table or project was written (`export`, `mapping-table`, `init`)                |
| 1    | The project has errors, including a file that is not JSON (`export` writes nothing), or the data file's header has errors (`init`) |
| 2    | The command could not run: wrong arguments, a file it cannot read or write, or (`validate`) FHIR packages it cannot load           |
