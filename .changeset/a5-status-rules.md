---
"@cindermed/api": minor
---

Row statuses (A5, #42). Only owners and reviewers may set a status to Approved, or change a status away from Approved. A change of the status alone, to another status, needs edit or approve, so a reviewer can send a row back without editing it. Editing the content of an approved column, role, row or value map sets its status back to To review. A refused change gets 403, with the actions it needs, and refuses its whole batch.
