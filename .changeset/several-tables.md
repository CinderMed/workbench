---
"@cindermed/web": minor
---

A project can hold several tables (B11), such as patients, stays and events: each imported data file becomes one more table with its own column dictionary. The import review takes the table's description and its row key, checked on the file's rows (blank or repeated keys are counted, never shown). The list of tables shows each table's description and row key, and a table's menu edits its name, description and row key (warning that a new key changes the resource ids) or deletes it with its columns, saying first what uses it.
