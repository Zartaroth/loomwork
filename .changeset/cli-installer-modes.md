---
'loomwork': minor
'@loomwork/core': minor
---

`loomwork init` now has all three modes: **new** (full interview with a goal and phases, draft docs with `status: draft`, and a first ticket for the Orchestrator), **from a base** (`--base <git-url|path>`: copies the base without `.git` or overwriting files, keeps its `AGENTS.md`, ADRs and docs and adds Loomwork's around them) and **adopt** (surveys the README, docs, ADRs and manifests and puts the survey in the first ticket). `--mode` scripts the choice, and `--yes` picks adopt for a repository that already has files. `--import-issues` imports open GitHub issues as `proposed` tickets; approving one links it to its issue, and the sync then prefixes that issue's title with `[ID]`. Tickets get an optional `importedFrom` field for this.
