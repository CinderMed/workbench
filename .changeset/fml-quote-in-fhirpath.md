---
"@cindermed/fml": patch
---

A value-map value or a condition value with `'` (an Italian `dell'orto`, `Valle d'Aosta`) is compared in base64 in the generated FHIRPath, `$this.encode('base64') = '…'`, so the HL7 engine can run the map (#204). Other values keep their readable form.
