---
'@loomwork/core': minor
'@loomwork/orca-plugin': minor
---

Rename ticket state identifiers to English (`proposed`, `backlog`, `ready`, `planning`, `plan-review`, `in-progress`, `blocked`, `in-review`, `done`, `discarded`), add the `planning` and `plan-review` states with size-based `plan-submit` and `plan-approve`/`plan-reject` CLI commands, bump `loomwork.yaml` to `schemaVersion: 2` with built-in English/Spanish column labels, add migration `0002-english-states` (marking pre-existing history entries with `rules: v1`), and update the Orca plugin columns, transitions, and vendor bundle.
