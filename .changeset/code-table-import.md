---
"@cindermed/web": minor
---

The import wizard reads code tables (B3, #111): one row per allowed value of a column, such as MIMIC-IV `d_labitems`. Choose the code, label and optional code-system columns of the file, and the column of the project that gets them as allowed values; existing values are kept and updated, or replaced. It can also create a draft value map from the codes to a code system. The codes are shown in a virtualized list, so tables of thousands of codes stay usable.
