---
"@cindermed/web": minor
---

The import wizard reads dictionaries too (B3): one row per variable, each column of the file given a role (variable name, label, description, type, value label, value code, section, or ignore), proposed from the headers. Rows without a variable name become allowed values of the variable above, and rows with only a label become sections (the Metastra format). Before confirming, the review shows the variables, sections and allowed values, with fixable warnings: type rules for the file's types, variables without a type, values without a code, how multiple choices are written, and tidied names. The settings are saved as the table's import profile and can be reused for another sheet. The Metastra FirstOverview sheet gives 100 variables in 11 sections.
