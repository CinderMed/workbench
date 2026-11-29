# ADR-0029: Comments on objects, cells and value-map entries

- Status: accepted
- Date: 2026-11-29
- Module: 4 (Platform)
- Issue: #43

## Context

A6 asks for comment threads "on a row, cell or value-map entry; mentions; resolution". The project format already has comments: `review.comments` on columns, roles, rows and value maps, each with an id, author, date, text, an optional `replyTo` and `resolved`. A comment can't say which cell or entry it's about, though. The module 4 plan, approved on 2026-11-27, keeps each comment as a database row of its own, so two people commenting on the same object never conflict. On 2026-11-29 the user chose to extend the format so that a comment can name its cell or entry.

## Decision

- **Project format 1.6.0** (a contract change, approved): a comment has an optional `on`, either `{ "field": "<property>" }` (a cell of a row, such as `path` or `transform`) or `{ "entry": "<source value>" }` (an entry of a value map), never both.
  - 1.5.0 files are read as they are, and saved again as 1.6.0. A migration test covers it.
  - The example projects are moved to 1.6.0.
- **Storage.** A comment is a row of `entities`, kind `comment`, with `parent_id` set to the object's `<kind>/<id>` (migration 0004). Objects are stored without `review.comments`, and the project file gets them back, in the order they were made, when it is reassembled. An import splits a file's comments into rows.
  - Comments change only through their routes. When a write of an object carries a copy of the object's comments, the copy isn't stored, and it doesn't count as a content change for the review rules (ADR-0027).
  - Deleting an object deletes its comments.
- **A comment needs a review.** Commenting on an object that has none gives it `{ "status": "todo" }` in the same transaction, as a new version of the object.
- **Threads are flat.** A reply's `replyTo` is the first comment of the thread, even when it answers a reply. Deleting the first comment deletes the thread, because a `replyTo` to nothing would be an integrity error.
- **Who may do what.**
  - Commenting, replying, resolving and reopening need `comment`.
  - Only the author may change a comment's text. The author is the user of the comment's first revision.
  - Deleting needs the author or `manage`.
  - Changes carry `If-Match`, as objects do (ADR-0028).
- **Author.** The file's `author` is the user's display name when the comment was made. The user's id stays in the database, in the revisions.
- **Mentions.** A mention is `@` followed by a user's display name, in the text. `GET /comments?mentions=me` lists the comments that mention the caller. Nothing is sent to anyone.
- **Routes.**
  - `GET /api/projects/{p}/comments`, with optional `target=<kind>/<id>`, `unresolved=true` and `mentions=me`;
  - `POST /api/projects/{p}/comments` (`target`, `text`, `replyTo`, `on`);
  - `PATCH` and `DELETE /api/projects/{p}/comments/{id}`.
  - Comments have a history, like every object (#220).
  - Every write checks that the project still matches the schema, or nothing is kept.

## Alternatives considered

- **Comments only on whole objects.** That needs no contract change, but cells and entries, which A6 names, would wait for a later module.
- **Comments inside their object's row.** That's simpler storage, but every comment would conflict with every edit of its object.
- **A target of the cell's path inside the object (JSON Pointer).** That's more general, but rows have flat cells and entries are found by source value, so `field` and `entry` are enough and easier to show.

## Consequences

- The grid shows and adds comments in the next PR (module 4, branch 7b-2).
- The export package's project copy still leaves comments out (ADR-0012); the H3 JSON export has them.
