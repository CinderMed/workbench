---
"@cindermed/api": minor
"@cindermed/web": minor
---

Module 4, the platform: several people now work on the same projects through the API, signed in with Keycloak.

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
