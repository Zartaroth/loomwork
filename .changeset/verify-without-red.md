---
'@loomwork/core': minor
'loomwork': minor
---

Allow `verify <id>` to run checks and record `### Evidence` without a red commit when the ticket's TDD policy is `optional` or `none` (SDD §9.5): skips the contract lock check and contract tests, runs `testCommand` and deduplicated area checks once, writes `Test contract: no red commit (policy <p>)` and `### Evidence` into `## Report`, appends a verification result entry to `## Log`, leaves the `tdd` frontmatter field absent, and updates `formatVerifyResult` to format no-red verification output. Tickets with `required` policy without a red commit continue to be refused.
