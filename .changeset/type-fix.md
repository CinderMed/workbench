---
"@cindermed/model": minor
"@cindermed/fhir-defs": minor
"@cindermed/web": minor
---

One-click fix of `TYPE_NEEDS_TRANSFORM` (D7, #194): the type check gives the transform a row needs as a structured `fix` on its result (a conversion, a value map with the element's type as target, or the quantity transform), and the grid's details bar applies it at once when it needs nothing more, or opens the transform editor on it with the matching value maps first.
