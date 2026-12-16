---
"@cindermed/api": minor
---

Validation, verification and exports from the API (#276): `GET /api/projects/{p}/issues` runs the full validation, FHIR level included, on the project's own definition index; `POST /api/projects/{p}/verify` generates the FML of every table and checks it against the official grammar without a download, with the FML itself only for the roles of the FML view; `POST /api/projects/{p}/exports` downloads the FML package (`fml`, blocked by errors), the mapping table (`csv`, a zip of one file per sheet with a comma, semicolon or tab delimiter, or `xlsx`) and the project file (`json`).
