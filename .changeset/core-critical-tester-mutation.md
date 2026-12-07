---
'@loomwork/core': minor
'@loomwork/orca-plugin': minor
---

Add critical-area separate-tester enforcement and periodic mutation-report import (SDD §9.4–§9.5):

- Configure `tdd.criticalAreas` (validated against `fields.areas`, default `[]`) and per-ticket `critical: true | false` overrides (`--critical` in `create`/`edit`), surfaced by `show`, `dor`, and the Orca plugin board cards and detail drawer.
- Record `tdd.red: { sha, by, dispatch }` on `red` (while retaining backward-compatible parsing for legacy string `red` records) and refuse `review` on critical `required` tickets when called by the same dispatch or manual actor.
- Add `@stryker-mutator/core` and `@stryker-mutator/vitest-runner` devDependencies in `@loomwork/core` with `stryker.config.json`, `pnpm --filter @loomwork/core mutation`, and idempotent `mutation-import <report.json> --parent <id> [--max 10] [--min-survivors 3]` proposing `solver` `chore` tickets for surviving mutants.
