---
"@cindermed/web": minor
"@cindermed/api": minor
---

The mapping grid on the API (#221). **Open** on a project shows the grid and roles of the local mode, saved through the API: every change is one batch with the versions it read, and the grid then shows what the server holds. If someone else saved an object meanwhile, a dialog compares the two versions field by field. You keep yours, which is saved on top of theirs, or keep theirs (A3). The open project stays in the URL. The API gives the grid the project file with every object's version (`GET /api/projects/{p}/file`). The local mode is unchanged and stays the default of the development server.
