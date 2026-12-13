---
"@cindermed/terminology": minor
"@cindermed/api": minor
"@cindermed/web": minor
---

Terminology providers (E2): BioPortal search and the LOINC FHIR terminology server, each the fallback of the other, with a 24-hour in-memory cache. The API serves `GET /api/terminology`, `/api/terminology/search` and `/api/terminology/lookup` to signed-in users, with the keys only in its environment; the value map editor of the signed-in app searches codes and assigns one to an entry.
