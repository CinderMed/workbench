-- When each user last signed in (#19 fix). An identity provider can give the same person a new
-- subject (Keycloak's development realm is imported again with new ids), so several users can
-- share a verified email: an invitation goes to the one who signed in last.

ALTER TABLE users ADD COLUMN seen_at timestamptz NOT NULL DEFAULT now();
