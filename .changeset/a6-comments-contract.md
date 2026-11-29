---
"@cindermed/model": minor
"@cindermed/api": minor
"@cindermed/cli": patch
---

Comments on objects, cells and value-map entries (A6, #43, ADR-0029). Project format 1.6.0 gives a comment an optional `on`: the cell of a row (`field`) or the entry of a value map (`entry`) it is about. 1.5.0 files are read as they are. The API keeps each comment as a row of its own and folds them into `review.comments` in the project file. Routes:

- list, with filters for one object, the unresolved comments and the ones that mention me (`@Name`);
- comment, reply, resolve and reopen;
- change a comment's text (its author) and delete a thread (its author or an owner).

Comments have a history, are deleted with their object, and give an object without a review the status To do.
