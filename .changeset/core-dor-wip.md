---
'@loomwork/core': minor
'@loomwork/orca-plugin': minor
---

Enforce a Definition of Ready on every transition into `ready` (required Spec sections, "Done when" with at least one acceptance criterion `AC<n>` and unique ids, size S/M/L, dependencies done, role in the roster, and a regression test for bugs), refusing with `DOR_FAILED` and every failing rule listed; add WIP limits on `start` (`WIP_LIMIT`, total and per assignee) with an Owner-only `--force` recorded in history. Both are configured in the now-typed `dor` and `wip` sections of `loomwork.yaml`, with defaults when missing. Add `lw dor <id>` (`--json`), WIP counters in `lw board`, and `check` warnings (`DOR_NOT_MET`, `WIP_OVER_LIMIT`). The Orca plugin shows `WIP n/max` in the board header and a DoR warning badge with the failing rules on `ready` tickets.
