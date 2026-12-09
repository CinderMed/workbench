# @cindermed/api

## 0.9.0

No changes in this release.

## 0.8.0

### Minor Changes

- a3e1033: Module 6, roles and references: the roles of a template, the references between them and the relations between tables are now made in the UI.

  - **Roles (C1–C6):**
    - **Type and profile:** the type comes from the FHIR version's list and the profile from the project's packages, with a description.
    - **Multiplicity:** how many resources a role makes, one per row or one per group of key columns.
    - **Context:** the Patient and Encounter the role belongs to, proposed when there is only one.
    - **Creation condition:** set through a guide, with rules on the table's columns. A condition beyond the guide is kept as it is.
    - **Fixed values:** codes typed by hand show "not checked" until module 8.
    - **Stable id rule:** hashed or readable, with a preview of the ids' shape and length, never a data value.
  - **Relations between tables (B11):** declared in the Source tab. The pairs are proposed from the key of the table pointed to and matched by name, need columns of the same type, and show which references use them.
  - **Automatic references (F2, F3, ADR-0032):** a role's context fills its `subject` (or `patient`) and `encounter`, previewed in the role editor and saved with the role.
    - A reference is made only when the target's id columns are among the role's own: a per-visit Observation points to the visit's Encounter, a Condition made once per patient doesn't.
    - For a role of another table, the reference goes through the only relation that reaches the target's id.
  - **Reference rows in the grid (F1):** **Add reference row** points an element to a role its `targetProfile` allows, through a relation for a role of another table, with rule 5 checked.
  - **Reference graph (screen 6, a first version of F5):** under the roles list.
    - Each role is a box coloured by table, and each reference an arrow labelled with its element.
    - Arrows are dashed when automatic; a role with no reference is marked; a box opens its role.

  Known limitations:

  - Automatic references need the FHIR definitions: without them, add reference rows in the grid.
  - The reference graph has no zoom, dragging or editing yet (F5, V2), and sits under the list rather than beside it.
  - Relations are declared in the signed-in app's Source tab only. The local mode keeps the relations of the project file.
  - npm publishing is still deferred (#216).

## 0.7.0

### Minor Changes

- b2b82c8: The signed-in app now runs the FHIR checks and the path picker in the production build (#230, ADR-0030). The API builds each project's FHIR definition index from its FHIR version and IG packages, keeps it on the `fhir-packages` volume, and serves it to the project's members. The validation worker reads it through the page, never with the access token. A new FHIR packages panel on the projects page shows whether a project's definitions are ready. Owners can add a package from packages.fhir.org, upload an IG package as a `.tgz` file (A1, used by that project only), and remove a package.

### Patch Changes

- Updated dependencies [b2b82c8]
  - @cindermed/fhir-packages@0.1.0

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

- 60599f7: Sign-in and project roles (A2, #19, ADR-0027). The API checks each request's Keycloak access token: signature with the realm's keys, issuer, expiry and the web client. Every project route enforces the specification's permissions for the five roles. Non-members get 404 and members without the permission get 403. New routes: `GET /api/me`; the members of a project, with role changes, removal (always one owner left) and leaving; invitations by email, accepted when a user with that verified email signs in (no email is sent); and project deletion by owners. New settings: `OIDC_JWKS_URL`, where the realm's keys are fetched, and `TRUST_PROXY`, the proxies whose forwarded address the rate limit counts.
- 8aaa396: Safe concurrent saving (A3, #20, ADR-0028). Every update, delete and settings change carries the version it read in `If-Match`, and reads give it as an `ETag`. A write without the header gets 428. A write on a version that changed meanwhile gets 409, with each object's current version and value, so the UI can compare and choose. `POST /api/projects/{p}/entities:batch` applies up to 2000 changes in one transaction, all or nothing (D8). Request bodies are validated strictly: an unknown field or a wrong type is a 400, never dropped or converted.
- ffc0e26: Row statuses (A5, #42). Only owners and reviewers may set a status to Approved, or change a status away from Approved. A change of the status alone, to another status, needs edit or approve, so a reviewer can send a row back without editing it. Editing the content of an approved column, role, row or value map sets its status back to To review. A refused change gets 403, with the actions it needs, and refuses its whole batch.
- 5b71dd7: Comments on objects, cells and value-map entries (A6, #43, ADR-0029). Project format 1.6.0 gives a comment an optional `on`: the cell of a row (`field`) or the entry of a value map (`entry`) it is about. 1.5.0 files are read as they are. The API keeps each comment as a row of its own and folds them into `review.comments` in the project file. Routes:

  - list, with filters for one object, the unresolved comments and the ones that mention me (`@Name`);
  - comment, reply, resolve and reopen;
  - change a comment's text (its author) and delete a thread (its author or an owner).

  Comments have a history, are deleted with their object, and give an object without a review the status To do.

- b8a3f81: History as infrastructure (#220). Every write keeps the state it leaves each object in, project settings included, with its version, author, date and kind of change (import, create, update or delete), in the same transaction as the write. `GET /api/projects/{p}/entities/{kind}/{id}/history` and `GET /api/projects/{p}/history` list an object's revisions, newest first. A deleted object keeps its history. The history UI and restore (A7) come in V2.
- 524a299: The API stores projects in PostgreSQL, one row per object of the project file (#219, ADR-0026). It imports a project file (`POST /api/projects:import`) and exports it back byte for byte (`POST /api/projects/{p}/exports`, format `json`). It reads and changes the settings and each object, giving new objects an id, and keeps only changes that leave the project schema-valid. Each client address gets 600 requests a minute (429 past that). Errors are RFC 9457 problem details, and the OpenAPI document is at `/api/docs`. Every project route needs an authenticated member; until sign-in arrives (#19) no caller is accepted.
- f86f633: The mapping grid on the API (#221). **Open** on a project shows the grid and roles of the local mode, saved through the API: every change is one batch with the versions it read, and the grid then shows what the server holds. If someone else saved an object meanwhile, a dialog compares the two versions field by field. You keep yours, which is saved on top of theirs, or keep theirs (A3). The open project stays in the URL. The API gives the grid the project file with every object's version (`GET /api/projects/{p}/file`). The local mode is unchanged and stays the default of the development server.

### Patch Changes

- 7168a32: An invitation by email now goes to the user who signed in last with that verified email. Before, when the identity provider had given the same person a new subject, for example after Keycloak's development realm was imported again, the membership could go to the old user, who would never see the project. Users now record when they last signed in.
- Updated dependencies [c6ae4fc]
- Updated dependencies [5b71dd7]
  - @cindermed/model@0.7.0

## 0.5.0

### Minor Changes

- aa27f95: Module 3b (long tables and the publishing groundwork): the generator writes choice elements with their chosen type (#156), the concatenation transform (#98), a quantity's unit taken as text from a column (#108) and quantities on a nested element such as `referenceRange.low` (#125). Time zones are declared at the border (#107): a table or column names a fixed offset or an IANA zone, daylight saving is applied from a tzdata snapshot copied into each normalization specification, and a date-time with a time and no zone is an error (`TIME_ZONE_MISSING`). The export manifest pins every FHIR package by the SHA-256 of its tarball (#146). An R5 golden case (#78) and the MIMIC-IV demo slice join the golden suite; the slice matches the MIMIC-IV on FHIR demo on its key fields, with the accepted differences listed and checked (#198).

  Formats: project 1.5.0, normalization 1.3.0, manifest 1.1.0; older files are read as they are.

  **Not published to npm:** publishing is deferred after the MVP (#216). Every pull request packs the core packages and the CLI and checks the tarballs; use them from the repository as before (`pnpm -r build`, `pnpm cindermed …`).

  Known limitations:

  - #204: a value-map condition on a value with an apostrophe (`Crohn's`) is read wrongly by the HL7 engine, which drops FHIRPath escapes; avoid such source values in value maps for now.
  - The grid edits neither `dateFormat` nor `timeZone`: a `TIME_ZONE_MISSING` error is fixed in the project file until the column dictionary (B4, module 5).
  - R5 projects do not load `hl7.terminology.r5` by default: bindings to its value sets are checked only when the project lists the package in `project.packages`.
  - #194: a cell with `TYPE_NEEDS_TRANSFORM` names the transform to use, but it is still set by hand.
  - The grid still runs only in the local mode, with no login, until module 4; the Docker images do not contain it.

## 0.4.0

### Minor Changes

- bcdac1f: Module 7 (the mapping grid, in the local mode): the spreadsheet-style grid with groups by section or role, the path picker with named slices, guided transforms, filters and bulk actions (D1–D5, D8), a minimal role editor, inline validation with the same checks as `cindermed validate` (D7), and two CLI commands: `cindermed init` (an empty project from a data file's header) and `cindermed fhir-index` (the FHIR definitions for the browser).

  **The grid runs only in the local mode**: the Vite development server on your own computer, bound to `127.0.0.1`, editing one project file. Start it from the repository root with `pnpm -r build`, then `pnpm --filter @cindermed/web dev`, and open `http://127.0.0.1:5173`; write the FHIR definitions once with `pnpm cindermed fhir-index <project.json> --out apps/web/.fhir-index`. The production build and the Docker images, `workbench-web:0.4.0` and `latest` included, **do not contain the grid**.

  No login, no shared projects and no API storage until module 4: the local mode has no login and must never be exposed on an address other people can reach.

  Known limitations:

  - #156: on a choice element (`value[x]`), a value whose type is not the chosen one is reported as `TYPE_MISMATCH` and greyed in the path picker, until the generator writes choice elements with an explicit type.
  - #194: a cell with `TYPE_NEEDS_TRANSFORM` names the transform to use, but it is set by hand in the transform editor; a one-click fix is planned.
  - #98: concatenation is not offered in the transform editor until the FML export can write it; a row that already has one (from a project file) shows a notice, and `cindermed export` refuses it (`TRANSFORM_UNSUPPORTED`).
  - Review statuses can be set in bulk, but statuses and comments as a workflow (A5, A6), with who may set them, come with module 4.

### Patch Changes

- 84850af: Third-party dependencies are pinned to the exact versions already in the lockfile (no version changes).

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
