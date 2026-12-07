---
'@loomwork/core': minor
'@loomwork/orca-plugin': minor
---

Implement the test contract workflow (SDD §9.2–§9.3, ADR-0008): typed `tdd` configuration (`testFilePatterns` and `policy` by ticket type and size), `red <id> [--commit <sha>]` to record the red commit and contract test files, `verify <id>` lock-check heuristics (deleted/renamed files, added `.skip`/`.only`/`.todo`/`xit`/`xdescribe`, fewer `expect(` calls, and weakened matchers, with `git patch-id` rebase resolution) writing a `### Test contract` table into `## Report` and recording `tdd.verified`, Orchestrator/Owner-only `unlock-test <id> --file <path> --reason "…"` logged in history and `## Log`, `review` TDD policy enforcement (`required`/`optional`/`none`), `check` validation and `TDD_MISSING_RED` warnings, and Orca plugin detail drawer display of the red commit, contract tests, and last `verify` result.
