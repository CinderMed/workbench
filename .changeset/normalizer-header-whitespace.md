---
"@cindermed/normalizer": patch
---

A column whose `sourceName` has surrounding spaces (as a dictionary may write it) now finds its header: names are compared in NFC, trimmed, on both sides. Before, the column was skipped and its values were lost without an issue.
