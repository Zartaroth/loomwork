---
'@loomwork/core': minor
---

Implement the cheap test runner and verification evidence workflow (SDD §9.5): configurable `tdd.baseBranch`, `tdd.testCommand`, `tdd.relatedCommand`, and `tdd.checks` with `{base}` and `{files}` placeholder substitution, `test <id> [--all]` running affected tests against merge-base with compact output (failures + one-line summary) and full logs in `.loomwork/runs/<ticket>/<n>.log` (auto-gitignored in `.loomwork/.gitignore`), `verify <id>` executing contract tests, `testCommand`, and deduplicated ticket-area checks once and writing the `### Evidence` table into `## Report`, `report <id>` preserving `### Test contract` and `### Evidence` subsections owned by `verify`, and root Vitest projects / Turbo `test` configuration so default commands run in the monorepo.
