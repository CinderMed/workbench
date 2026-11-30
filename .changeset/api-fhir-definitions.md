---
"@cindermed/api": minor
"@cindermed/web": minor
---

The signed-in app now runs the FHIR checks and the path picker in the production build (#230, ADR-0030). The API builds each project's FHIR definition index from its FHIR version and IG packages, keeps it on the `fhir-packages` volume, and serves it to the project's members. The validation worker reads it through the page, never with the access token. A new FHIR packages panel on the projects page shows whether a project's definitions are ready. Owners can add a package from packages.fhir.org, upload an IG package as a `.tgz` file (A1, used by that project only), and remove a package.
