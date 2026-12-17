---
"@cindermed/api": major
---

Module 9, export and acceptance: CinderMed 1.0.0, the first complete version of the workbench. A dataset goes from its data dictionary to a verified FML package in the signed-in app, and the complete Metastra FirstOverview form (100 variables) exports with no errors.

- **Export page (G7, G10, H1, H3):** an **Export** tab runs the server's full validation, FHIR level included. Each finding opens its cell in the grid, and errors block the FML package.
  - **Verify FML** generates the map of every table and checks it against the official FML grammar, with an optional package version.
  - The downloads are the FML package, the mapping table (CSV with a comma, semicolon or tab delimiter, or Excel) and the project file.
  - Viewers see the validation only.
- **FML view (G6):** owners and engineers see the generated map of each table, read only and highlighted. Each rule shows the row of the grid it comes from, and a row's details open its rules.
- **API:** `GET /api/projects/{p}/issues` validates, `POST /api/projects/{p}/verify` checks the FML, and `POST /api/projects/{p}/exports` downloads every format, with the same results as `cindermed validate` and `cindermed export`.
- **Normalization:** a column whose name in the data has outer spaces, as a dictionary may write it, now finds its header. Before, its values were dropped without a message.
- **Acceptance:** an end-to-end test on the full stack covers sign-in, a new project, the Metastra dictionary import, three rows mapped in the grid and the FML export. A golden case maps the complete FirstOverview: 61 variables to 36 resources, and 39 marked excluded or not mappable with their reasons. It runs through the HL7 engine with no errors.
- **Documentation:** two walkthroughs in the Guides, Metastra (a wide table, from the dictionary to the Bundle) and MOTU (three related tables, with references across them). Their excerpts are checked against the example files on every change.

Versions: the web app and the API become 1.0.0. The domain packages (model, fml, export, normalizer, fhir-defs and the others) and the CLI stay 0.x until their programming interfaces are published (#216). The project file format stays 1.6.0.

Known limitations:

- The local mode has no Export page: use `cindermed validate` and `cindermed export` there.
- Only LOINC codes are searched and checked; codes of other systems are typed by hand.
- A value with an apostrophe in a value map condition is still dropped by the HL7 engine (#204).
- npm publishing is still deferred (#216).
- A walkthrough of a long table (one row per measurement) is still to come; the MIMIC-IV demo example shows the shape.
