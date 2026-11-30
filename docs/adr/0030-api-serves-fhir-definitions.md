# ADR-0030: The API builds and serves each project's FHIR definitions, and takes uploaded IG packages

- Status: accepted
- Date: 2026-11-30
- Module: 5 (Source), branch `feature/api-fhir-packages`
- Issues: #230; the `.tgz` package upload of A1 (moved to module 5 on 2026-11-27)

## Context

The browser runs the FHIR checks (D7) and the path picker (D3) on the compact definition index (ADR-0013). Until now only the Vite development server served an index, from `apps/web/.fhir-index` (ADR-0021). So the production build validated without FHIR definitions: the checks said they were unavailable, and the path picker had no element tree.

The specification lists `GET /fhir/{version}/types` and `/elements?type=…&profile=…`. ADR-0013 planned instead that the API serves the index files under the index id, with the exact routes fixed later. A1 also asks for IG packages "from packages.fhir.org or from a .tgz file", and only the registry was supported.

On 2026-11-30 the user added #230 and the `.tgz` upload to module 5, as its first branch, and accepted this ADR after reviewing #240.

## Decision

### A shared Node package loader

The package loader moves from `apps/cli/src/fhir-packages.ts` to a new workspace package, `@cindermed/fhir-packages`, as ADR-0013 planned for when both apps need it. The CLI and the API depend on it. It does file and network I/O, so it is not a domain package (ADR-0001). It is packed and checked with the other publishable packages, because the packed CLI depends on it.

It gains two things:

- `localDirs`: folders laid out like the FHIR package cache and searched before it, never downloaded into.
- `installPackage(tarball, dir, { fhirVersion })` installs an uploaded tarball after the same checks as a download: entry types, paths and extracted size (ADR-0013 addendum).
  - Its `package/package.json` must have a valid `name` and `version`. With `fhirVersion`, it must also declare that FHIR version.
  - A core package (`hl7.fhir.r4.core`, `hl7.fhir.r5.core`) is refused. Its content is pinned by digest and always comes from the registry.
  - The tarball's SHA-256 is kept next to the package, so the index and the export manifest pin it (ADR-0025).
  - The same tarball again changes nothing. Another tarball with the same id and version is a conflict: remove the upload first.

### Where the API keeps packages and indexes

They live in one data folder (`FHIR_DATA_DIR`, the `fhir-packages` volume at `/app/.fhir` in Docker Compose):

| Folder                                | Content                                                                                                     |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `packages/`                           | The FHIR package cache, shared by every project (downloads from `FHIR_PACKAGE_REGISTRY`)                    |
| `cindermed/uploads/<project digest>/` | One project's uploaded packages, laid out like the cache; the folder is named by a digest of the project id |
| `cindermed/indexes/<indexId>/`        | Built indexes, as served (`index.json` and the documents), written aside and renamed into place             |
| `cindermed/index-keys/<key>.json`     | Which index a FHIR version, package list and set of uploaded tarballs gives                                 |

- **Uploads belong to one project.** A package uploaded to one project is never used by another, even with the same id and version. A shared cache would let one owner replace, for everyone, a package that the registry also publishes.
- **An index is built once.** The key is the FHIR version, the package list and the digests of the project's uploads. Concurrent requests for the same key share one build. A restart reads the kept key file.
- `FHIR_OFFLINE=true` never downloads. Packages must then be in the cache or uploaded.

### Routes

| Route                                                   | Role             | Answer                                                                                                                                                                                            |
| ------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/projects/{p}/fhir-defs`                       | any member       | `{indexId, fhirVersion, packages, issues}`, the index built on first use. A package that can't be found, downloaded or read is 422 `fhir-packages-unavailable`, and the detail says which package |
| `GET /api/projects/{p}/fhir-defs/{indexId}/{file}`      | any member       | A file of that index, `Cache-Control: private, max-age=31536000, immutable`. Only the project's current index is served; any other id is 404                                                      |
| `GET /api/projects/{p}/fhir-packages`                   | any member       | The uploaded packages: `{id, version, tarballSha256}`                                                                                                                                             |
| `POST /api/projects/{p}/fhir-packages`                  | owner (`manage`) | The tarball's bytes (`application/gzip` or `application/octet-stream`, at most 50 MB): 201 when installed, 200 when the same tarball was already there, 409 `package-conflict`, 422 when refused  |
| `DELETE /api/projects/{p}/fhir-packages/{id}/{version}` | owner (`manage`) | 204                                                                                                                                                                                               |

These routes replace the specification's `GET /fhir/{version}/types` and `/elements`. The browser already reads index documents through `FhirDefinitions` (ADR-0013): one manifest and the documents it needs, cached forever under a content-addressed id. Element trees computed by the server would duplicate that code and could not be cached under an id. The index is per project, not per FHIR version, because a project's IG packages change it.

Uploading a package does not change the project. The web app then adds `{name, version}` to `project.packages` through the settings route, as for a registry package. The project format is unchanged.

### The web app

- The signed-in app gets its validator and definitions per open project (`ValidationFor`).
- One Web Worker validates. Each request names the project's index id, or says why there is none.
- The worker never holds the access token. It asks the page for each index file, and the page fetches the file through the API client, with the user's session.
- The index is looked up again when the project's FHIR version or packages change. A failed lookup is kept for 30 s, so typing does not ask the API to rebuild a broken package list on every edit.
- The development server's `/fhir-index/` stays for the local mode only. With `VITE_APP_MODE=api`, development uses the API too.
- A "FHIR packages" panel on the projects page shows each project's packages and whether its definitions are ready. Owners can upload a `.tgz`, add a registry package by `name#version`, and remove a package.
- Nginx in front of the API accepts bodies up to 50 MB, the API's own limit for uploads. Its default was 1 MB.

## Alternatives considered

- **The specification's `types` and `elements` routes.** The server would compute element trees, and the browser's `FhirDefinitions` would need a second source. Answers could not be cached under a content id.
- **Uploads in the shared cache.** Simpler, but one project's upload would change the definitions of every project that lists the same id and version, and could shadow the registry's package.
- **Serving any index to any signed-in user.** Indexes are content-addressed and FHIR definitions are public, but an uploaded IG may not be. Membership is checked on every file.
- **The worker fetches with the token.** The token would be passed into the worker on every request, and the worker would need its own handling of an expired session.
- **Building indexes in a worker thread.** A first build reads a core package for a few seconds. It runs on the API's event loop for now, once per package list. If it slows other requests in practice, it can move to a `worker_threads` pool without changing the routes.

## Consequences

- The production build runs the same FHIR checks as `cindermed validate`. The Docker Compose E2E test proves it (`apps/web/e2e/platform/fhir-definitions.spec.ts`).
- The first use of a FHIR version downloads its core package into the volume: about 13 MB (R4) or 17 MB (R5), once per installation.
- The API image creates `/app/.fhir` owned by `node`, so a new or empty `fhir-packages` volume is writable.
- The spec's REST API table lists these routes in place of `/fhir/{version}/…`.
- Removing an upload that the project still lists makes its definitions unavailable until the package is listed again or removed. The panel removes the listing first.
