---
'@loomwork/core': minor
'@loomwork/orca-plugin': minor
---

Replace `backlog.yaml` and `.backlog/` (branch `backlog`) with versioned `loomwork.yaml` v1 (`schemaVersion`, `project.language`, `roster`, `orca`, and reserved `wip`/`dor`/`tdd` sections) stored on branch `loomwork` in `.loomwork/`. Add an idempotent migrations framework (`pnpm lw migrate [--dry-run] [--language]`), migration `0001-backlog-to-loomwork`, write refusal on older schema versions, and `--language` / `--roster` flags on `init`.
