---
'loomwork': patch
---

Orca plugin: each surface shows and changes only the board of its own project. The sidebar follows the focused workspace (a linked worktree resolves to its project) and never falls back to another project's board; a project without Loomwork gets a set-up screen that lists the other open boards. Requests and updates carry a project key and the plugin refuses a foreign one (`PROJECT_MISMATCH`) without writing; the large view stays bound to its project; PR status, filters, selection and live agents are kept per project. Filters and collapsed groups saved by earlier versions reset once.
