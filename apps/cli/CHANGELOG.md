# @cindermed/cli

## 0.6.3

### Patch Changes

- @cindermed/export@0.5.1

## 0.6.2

### Patch Changes

- Updated dependencies [b089327]
- Updated dependencies [264b19c]
  - @cindermed/export@0.5.0
  - @cindermed/normalizer@0.2.3

## 0.6.1

### Patch Changes

- Updated dependencies [d9a789b]
- Updated dependencies [0f5b237]
  - @cindermed/model@0.8.0
  - @cindermed/fhir-defs@0.3.0
  - @cindermed/export@0.4.1
  - @cindermed/normalizer@0.2.2
  - @cindermed/fhir-packages@0.1.1

## 0.6.0

### Minor Changes

- b70a4b3: The mapping table has an Issues column on every sheet: the codes and severities of the validation results on that line's mapping row, role, column or value map entry (a value map's own results on each of its lines, a table's on its first column). `mappingTables(project, results)` takes the results; `cindermed mapping-table` passes the project's schema, integrity and quality findings. Codes only, never the messages.

### Patch Changes

- b2b82c8: The FHIR package loader of the CLI is now the package `@cindermed/fhir-packages`, shared with the API (ADR-0030). It can also look for packages in extra folders before the cache (`localDirs`) and install an uploaded package tarball with the same checks as a download (`installPackage`), keeping its SHA-256 for the export manifest. The CLI behaves as before.
- Updated dependencies [b2b82c8]
- Updated dependencies [b70a4b3]
  - @cindermed/fhir-packages@0.1.0
  - @cindermed/export@0.4.0

## 0.5.1

### Patch Changes

- c6ae4fc: The signed-in app shows the user's projects (A1, H3, #18): the list with the user's role, a new project, a project file imported, and a project exported as JSON. A new project has a name, a description, a FHIR version (R4 or R5), a canonical base, its IG packages and its first table with the column names, because a project always has at least one table. Every API call carries the user's access token, which is renewed before it expires, and a session that has ended signs the user in again. In development, `VITE_APP_MODE=api` starts the signed-in app instead of the local mode. `checkHeader` and `newProject` (the project of `cindermed init`) move to `@cindermed/model`, as ADR-0022 planned, so the CLI and the web app make new projects the same way.
- 5b71dd7: Comments on objects, cells and value-map entries (A6, #43, ADR-0029). Project format 1.6.0 gives a comment an optional `on`: the cell of a row (`field`) or the entry of a value map (`entry`) it is about. 1.5.0 files are read as they are. The API keeps each comment as a row of its own and folds them into `review.comments` in the project file. Routes:

  - list, with filters for one object, the unresolved comments and the ones that mention me (`@Name`);
  - comment, reply, resolve and reopen;
  - change a comment's text (its author) and delete a thread (its author or an owner).

  Comments have a history, are deleted with their object, and give an object without a review the status To do.

- Updated dependencies [c6ae4fc]
- Updated dependencies [5b71dd7]
  - @cindermed/model@0.7.0
  - @cindermed/export@0.3.1
  - @cindermed/fhir-defs@0.2.1
  - @cindermed/normalizer@0.2.1

## 0.5.0

### Minor Changes

- cd92662: The generator takes element names and choice types from the FHIR definitions instead of a fixed list of names (#156, ADR-0023). `generateMap(project, plan, written)` gets them as plain data, which `@cindermed/export` resolves with `@cindermed/fhir-defs` for every path the generator writes (`pathsToWrite`). On a choice element, a value whose type is not the chosen one is written with that type (`res.value = create('string') as x, x.value = v`), and a type derived from Quantity, or a path through a choice, is opened with its type (`create('Age')`, `create('Quantity') as p`). No existing map changes. `exportPackage` now requires `definitions`, and `cindermed export` always loads them: `--no-fhir` applies to `validate` only, and the export stops with the reason when the FHIR packages cannot be loaded. The cells of #156 stay turned off until their golden cases.
- e625743: The export manifest pins its FHIR packages (manifest format 1.1.0, #146, ADR-0025). `packages` lists every package the definitions were built from, dependencies included, each with the SHA-256 of its tarball. The digest is pinned for the core packages; for the others the CLI computes it at download and keeps it in the package cache (`<id>#<version>/cindermed.json`), downloading the tarball again for a package cached without it. An unknown digest blocks the export with `EXPORT_PACKAGE_DIGEST_MISSING`. The definition index (format 1.2.0) carries the digest of each package as `tarballSha256`. 1.0.0 manifests still validate.

### Patch Changes

- 5b5460c: Each package now has the metadata a publish needs: `repository`, `homepage`, `bugs`, `engines` (Node 22.12 or later), a README and the LICENSE. Its tarball holds only `dist/` without source maps, its LICENSE and its README. Nothing is published: npm publishing is deferred after the MVP (#199), and every package stays private.
- Updated dependencies [cd92662]
- Updated dependencies [6b56067]
- Updated dependencies [29d3164]
- Updated dependencies [cd92662]
- Updated dependencies [e625743]
- Updated dependencies [5b5460c]
- Updated dependencies [3d4a3f1]
  - @cindermed/fhir-defs@0.2.0
  - @cindermed/export@0.3.0
  - @cindermed/model@0.6.0
  - @cindermed/normalizer@0.2.0

## 0.4.0

### Minor Changes

- 3801a69: `cindermed fhir-index <project.json> --out <folder>` writes the compact FHIR definition index of a project's FHIR version and packages (#173, ADR-0021); the web app's dev server serves `apps/web/.fhir-index` under `/fhir-index/` to the local mode, on localhost only and never in the production build.
- 99d4448: `cindermed init <data.csv>` writes an empty project from a data file's header (#172, ADR-0022): one table, every column `string`, no roles or rows. Options `--delimiter`, `--encoding`, `--header-row`, `--fhir-version`, `--canonical-base`, `--name`, `--table`, `--out`; empty or duplicate headers are errors, and an existing file is never overwritten. `--infer` writes a separate type report with suggested types and counts only, never cell values.

### Patch Changes

- Updated dependencies [84850af]
- Updated dependencies [232b1ec]
  - @cindermed/model@0.5.0
  - @cindermed/export@0.2.1
  - @cindermed/fhir-defs@0.1.1
  - @cindermed/normalizer@0.1.2

## 0.3.0

### Minor Changes

- 40357b2: Binding checks (D7, ADR-0016): every code a project writes to a bound code, Coding or CodeableConcept element (value-map targets, constants, fixed values, value actions, the allowed values of a copied categorical column) must be in the ValueSet, expanded offline from the FHIR packages — `BINDING_VIOLATION`, an error for required bindings and a warning for extensible and preferred ones; a required ValueSet that cannot be expanded gives a "binding not checked" warning. The definition index (format 1.1.0) carries the expansions of bound ValueSets, and the package loader reads ValueSets and CodeSystems.
- 3ddd95c: Cardinality, first version (D7, ADR-0018): `CARDINALITY_MISMATCH` (error) when a multiple-choice column is written through a value map without `repeat: eachValue`; `DUPLICATE_TARGET` (warning) when two writes reach the same single-valued element of a role and their conditions are not recognised as exclusive (the same column needed with different values, or with a value against none).
- db6c645: `cindermed validate` checks the project against the FHIR definitions of its version (D7, paths): every role's resource type and profile, and every path the project writes (mapping rows, fixed values, value-map actions, declared slices and their discriminators) — `PATH_NOT_FOUND`, `CHOICE_TYPE_REQUIRED`, `SLICE_NOT_REPEATING`, `EXTENSION_NOT_SUPPORTED`, `PATH_PROHIBITED`, `REPEAT_TARGET_NOT_REPEATING`, `RESOURCE_TYPE_UNKNOWN`, `PROFILE_UNKNOWN`, `PROFILE_TYPE_MISMATCH`. The FHIR packages come from the shared cache `~/.fhir/packages` and are downloaded once when missing; new options `--offline`, `--fhir-cache <folder>` and `--no-fhir`. `@cindermed/fhir-defs` exports `validateFhir` and `loadProjectDefinitions`; `@cindermed/model` exports `rowValueMaps`.
- f142b7f: Type compatibility (D7, ADR-0015): `cindermed validate` checks that each row's transform produces a value of the element's type, in R4 and R5 — `TYPE_MISMATCH`, `TYPE_NEEDS_TRANSFORM` (naming the transform), `COMPLEX_TARGET` (listing the elements that fit; a boolean on `Patient.name` is one), `TYPE_PRECISION` (warning), `EXPRESSION_NOT_TYPE_CHECKED` (warning) — and that fixed values, discriminators and value actions fit their elements. `cindermed export` runs the FHIR checks too, and their errors block the export (`--offline`, `--fhir-cache`, `--no-fhir`). `exportPackage` takes optional `definitions`.
- fb72156: Reference checks (F4, ADR-0017): `REF_TARGET_NOT_ALLOWED` (error) when a reference points to a role whose type the element's target profiles do not allow (a warning, "target not checked", when those profiles are not in the definitions); `REFERENCE_REQUIRED_MISSING` (warning) when a required top-level Reference of a role is not written; `ROLE_ORPHAN` (warning) when, with two or more roles, a role is linked to no other role.
- 87fe1bd: Profile slice names in element paths (#150, ADR-0020): slice names in `ElementPath` and `Slice.name` may start with an upper-case letter (`[A-Za-z][A-Za-z0-9-]*`, project format 1.4.0), so profile slices such as `category[VSCat]` can be written. `SLICE_NAME_UNUSABLE` (warning) reports a required profile slice whose name a project path cannot hold.

### Patch Changes

- 66425f3: `@cindermed/fhir-defs` builds and reads the compact FHIR definition index (ADR-0013): a manifest of the types and profiles of a FHIR version and its packages, and one small document per type, loaded on demand and checked against its SHA-256. The CLI gains the FHIR package loader (shared `~/.fhir/packages` cache, download from packages.fhir.org with pinned SHA-256 for the core packages, offline mode); no command uses it yet.
- deb01c4: The FHIR package loader refuses tarballs with entries other than files and folders (symbolic and hard links, devices, FIFOs) or with paths outside their folder, limits downloads to 100 MB and extracted packages to 500 MB, and gives up on a registry request after 120 s, each with a clear error and nothing left in the cache.
- Updated dependencies [7f23a9a]
- Updated dependencies [40357b2]
- Updated dependencies [3ddd95c]
- Updated dependencies [db6c645]
- Updated dependencies [f142b7f]
- Updated dependencies [fb72156]
- Updated dependencies [66425f3]
- Updated dependencies [e7b00e9]
- Updated dependencies [87fe1bd]
- Updated dependencies [911e043]
- Updated dependencies [33c11dd]
  - @cindermed/model@0.4.0
  - @cindermed/fhir-defs@0.1.0
  - @cindermed/export@0.2.0

## 0.2.0

### Minor Changes

- bbbf421: `cindermed export <project.json>` writes the export package as a deterministic zip or into a folder, with `--out`, `--package-version`, `--created-at` and `--format text|json`; a project with errors is not exported (exit code 1).
- 9b2ed46: `cindermed mapping-table <project.json>` writes the mapping table (H1) as one XLSX workbook (default) or as one CSV file per sheet in a folder, with `--format xlsx|csv`, `--delimiter`, `--out` and `--created-at`. Options that do not apply to a command are rejected.

### Patch Changes

- Updated dependencies [fb6d6a8]
- Updated dependencies [5724d33]
- Updated dependencies [833addf]
- Updated dependencies [9b2ed46]
- Updated dependencies [5ce287c]
- Updated dependencies [2940d8e]
- Updated dependencies [7111d06]
- Updated dependencies [4d77491]
- Updated dependencies [391d212]
- Updated dependencies [5724d33]
  - @cindermed/model@0.3.0
  - @cindermed/export@0.1.0

## 0.1.0

### Minor Changes

- 0f9df12: Add the `cindermed validate <project.json> [--format text|json]` command, with exit codes 0 (valid), 1 (errors) and 2 (could not run).

### Patch Changes

- Updated dependencies [9621442]
- Updated dependencies [baa2634]
- Updated dependencies [0f9df12]
- Updated dependencies [242c717]
  - @cindermed/model@0.2.0
