---
"@cindermed/model": minor
"@cindermed/api": minor
"@cindermed/web": minor
---

Coding verification (E4): the API looks up every new or changed code of a system it serves when it is saved, fills an empty display and the version, and records `verified`, `displayMismatch` or `notFound`; unchanged codes keep their result, and a save never fails because the terminology server is down. Integrity rule 11 reports `TERMINOLOGY_CODE_NOT_FOUND` (error) and `TERMINOLOGY_DISPLAY_MISMATCH` (warning), and the value map editor marks the result of each saved code. `codingsIn`, `isCoding` and `codingKey` find the Codings of any project object.
