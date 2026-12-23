---
'loomwork': minor
'@loomwork/core': minor
---

`upgrade` and `migrate` are Owner/Orchestrator only (a worker gets `PERMISSION_DENIED`; `--dry-run` stays open). They run pre-flight checks first (git identity, clean backlog worktree, no lock held), migration 0001 rolls back on failure, and `origin/backlog` is kept unless you pass `--delete-legacy-remote`.
