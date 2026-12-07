---
'@loomwork/core': minor
'@loomwork/orca-plugin': minor
---

Ticket prefix, areas and phases come from `backlog.yaml` instead of Fivold's hardcoded vocabulary. `init` accepts `--name`, `--prefix`, `--areas` and `--phases <file.yaml>` and writes neutral defaults otherwise. `pnpm lw` now runs against the repository it is called from.
