-- Comments (A6, #43): each comment is a row of its own, so two people commenting on the same
-- object never conflict. `parent_id` names the object commented on (`<kind>/<id>`); the project
-- file gets the comments back in that object's `review.comments`.

ALTER TABLE entities DROP CONSTRAINT entities_kind_check;
ALTER TABLE entities ADD CONSTRAINT entities_kind_check
  CHECK (kind IN ('source', 'column', 'sourceRelation', 'instance', 'mapping', 'valueMap', 'comment'));

ALTER TABLE entity_revisions DROP CONSTRAINT entity_revisions_kind_check;
ALTER TABLE entity_revisions ADD CONSTRAINT entity_revisions_kind_check
  CHECK (kind IN ('project', 'source', 'column', 'sourceRelation', 'instance', 'mapping', 'valueMap', 'comment'));
