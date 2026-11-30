---
"@cindermed/api": patch
---

An invitation by email now goes to the user who signed in last with that verified email. Before, when the identity provider had given the same person a new subject, for example after Keycloak's development realm was imported again, the membership could go to the old user, who would never see the project. Users now record when they last signed in.
