# 9. Test-driven workflow

Classic TDD (red → green → refactor), acceptance criteria as executable
examples (ATDD) and "reproduce the bug first", adapted to what works with agents
today ([ADR-0008](../decisions/0008-test-contract.md)):

- **Tests are the best oracle an agent can have.** With a verifiable target, an
  agent iterates on its own and hallucinates less.
- **The typical agent failure is cheating:** weakening, skipping or
  special-casing a test until it passes. The workflow makes that visible.
- **Tokens go on running and reading test output,** not on writing tests.
  The workflow runs little and prints less.

## 9.1 The test contract

A ticket's **Spec** lists acceptance criteria with ids:

```markdown
### Done when

- [ ] AC1 — Given a customer with projects, when it is deleted, then 409 CUSTOMER_HAS_PROJECTS
- [ ] AC2 — Given an invalid RUC check digit, when creating, then 400 with field `taxId`
```

The worker's **Plan** maps every criterion to the tests that prove it:

```markdown
- [ ] T1 red: AC1 → customers/DeleteCustomer.spec.ts › "rejects with projects"
- [ ] T2 red: AC2 → customers/Ruc.spec.ts › "rejects bad check digit"
- [ ] T3 green: domain + use case
```

For size L, the Orchestrator reviews this mapping during `plan-review`. It reads
test **names**, not code, which costs very few tokens.

## 9.2 Red commit and locked tests

1. The worker writes the contract tests first, runs them, and they fail.
2. It commits them as `test(<scope>): red — <ticket>`, and
   `pnpm lw red <id> [--commit <sha>]` (default `HEAD` of the caller's worktree)
   records `tdd: { red: { sha, by, dispatch }, tests: [<paths>] }` in the ticket
   front matter using `tdd.testFilePatterns` (legacy tickets with a plain string
   `red: <sha>` remain readable, resolving author/dispatch from the `red` history
   entry).
3. From then on the contract tests are **locked**. `pnpm lw verify <id>`
   compares them at `HEAD` with the red commit (resolving rebased commits by
   `git patch-id` when the recorded `red` commit is no longer an ancestor of
   `HEAD`), writes a `### Test contract` table into `## Report`, records
   `tdd.verified: { at, ok, commit }`, and flags:
   - a deleted or renamed contract test file;
   - an added `.skip`, `.only`, `.todo`, `xit`, `xdescribe` or `it.skip`-style call;
   - fewer `expect(` calls in the file;
   - a weakened matcher on a changed line (`toEqual`/`toStrictEqual` →
     `toMatchObject`/`toBeTruthy`/`toBeDefined`, `toBe(literal)` →
     `toBeTruthy`/`toBeDefined`, `toThrow(arg)` → `toThrow()`, or a literal
     replaced by `expect.any(`/`expect.anything(`).
4. Changing a contract test needs a reason in the **Log** and the
   Orchestrator's or Owner's approval (`pnpm lw unlock-test <id> --file <path> --reason "…"`),
   recorded in `tdd.unlocks`, `history`, and `## Log`. `verify` then reports
   that file as `unlocked (reason)` instead of flagging it.

## 9.3 Policy by type and size

Configurable in `loomwork.yaml` (`tdd:`). Defaults when missing:

```yaml
tdd:
  testFilePatterns: ['**/*.test.ts', '**/*.spec.ts', '**/__tests__/**']
  policy:
    feature: { S: optional, M: required, L: required }
    fix: { S: optional, M: required, L: required }
    bug: { S: required, M: required, L: required }
    chore: { S: none, M: none, L: none }
    docs: { S: none, M: none, L: none }
    spike: { S: none, M: none, L: none }
```

| Ticket              | Test contract (`policy`)            | Red commit | `review` gate                                            |
| ------------------- | ----------------------------------- | ---------- | -------------------------------------------------------- |
| feature or fix, M/L | `required`                          | Required   | Recorded `red` + passing `verify` after last code commit |
| bug, any size       | `required` (regression test in DoR) | Required   | Recorded `red` + passing `verify` after last code commit |
| feature or fix, S   | `optional`                          | Optional   | If `red` exists, passing `verify` after last code commit |
| chore, docs, spike  | `none`                              | —          | No TDD gate                                              |

## 9.4 Separate tester for critical areas

`loomwork.yaml` marks critical areas via `tdd.criticalAreas` (area ids
validated against `fields.areas`, default `[]`), and an optional ticket field
`critical: true | false` overrides the area rule. `show`, `dor`, and the Orca
plugin mark critical tickets. A critical ticket is split by the Orchestrator
into two dispatches:

1. A **solver** writes the acceptance tests **from the spec only**, without the
   implementation, and runs `pnpm lw red <id>` (recording `{ sha, by, dispatch }`).
2. The Orchestrator reassigns the ticket to the **builder**, who implements
   against those locked tests and cannot change them without unlocking.

On a critical ticket whose TDD policy is `required`, `review` is refused when
the red commit was recorded by the same dispatch (or, in manual mode, the same
actor) as the caller; for legacy string `red` records without a `red` history
entry, `review` fails closed. Everywhere else, one worker writes tests and code,
protected by the red commit.

## 9.5 Spending little

- **Affected tests only while working.** `pnpm lw test <id>` runs
  `tdd.relatedCommand` (default `pnpm vitest related --run {files}`) against the
  files changed between the `git merge-base` of `{base}` and `HEAD` (committed
  plus working tree; if nothing changed, it reports so without running tests).
  Passing `--all` runs `tdd.testCommand` (default
  `pnpm turbo run test --filter=...[{base}]`). `{base}` resolves `tdd.baseBranch`
  if set, otherwise `origin/develop`, `origin/main`, `develop`, or `main` in
  order, and substitutes its `merge-base` SHA.
- **Minimal output.** `pnpm lw test <id>` prints only failure lines plus a
  one-line summary with the log path, and writes the full output to
  `.loomwork/runs/<ticket>/<n>.log` (`runs/` is added to `.loomwork/.gitignore`
  on `init` and on the first `test` run).
- **One full run, at the end.** `pnpm lw verify <id>` runs the contract lock
  check, then executes once each in order: the contract tests (`tdd.tests` via
  `relatedCommand`), `testCommand`, and the deduplicated commands declared in
  `tdd.checks` for the ticket's areas (default `{}`). It logs each command to
  `.loomwork/runs/<ticket>/<n>.log`, writes both `### Test contract` and
  `### Evidence` (command, result, duration, log path) into `## Report`, and
  fails if any contract rule or command fails. When a ticket has no recorded
  `red` commit, `verify` refuses if its policy is `required`; when its policy is
  `optional` or `none`, `verify` skips the contract lock check and contract
  tests, runs `testCommand` and the area checks once, writes
  `Test contract: no red commit (policy <p>)` under `### Test contract` alongside
  `### Evidence`, appends a log entry with the result to `## Log`, and leaves
  the `tdd` frontmatter field absent (`tdd.verified` is not written).
  `pnpm lw report <id>` replaces only the free text of `## Report`, preserving
  the `### Test contract` and `### Evidence` subsections owned by `verify`.
- **Mutation testing, periodically.** Stryker (`pnpm --filter @loomwork/core mutation`
  with `packages/core/stryker.config.json`, scoped to `src/domain/**` and
  `src/core/**`) runs periodically—once per epic or phase, as a runner's ticket,
  never part of `verify` or `pnpm test`. `pnpm lw mutation-import <report.json> --parent <id> [--max 10] [--min-survivors 3]`
  reads Stryker's JSON report (`mutation-testing-report-schema`), groups
  surviving mutants by source file, and proposes at most `--max` `chore` tickets
  (`role: solver`, `size: S`, title `Kill N surviving mutants in <file>`, listing
  each mutant's line, mutator, and replacement in `## Spec`) for files with at
  least `--min-survivors` survivors. Re-importing the same report is idempotent
  by matching file and report hash in `## Spec`.

## 9.6 What the roles do

| Role                    | TDD duties                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Orchestrator            | Writes acceptance criteria with ids; reviews the test mapping of L plans; approves or denies test unlocks; schedules mutation runs |
| Worker · builder/solver | Red first, locked tests, `loomwork test` while working, `loomwork verify` before review                                            |
| Worker · runner         | Applies the same rules when its ticket touches code; runs mutation testing when dispatched                                         |
| Owner                   | Sets the `tdd` policy and the critical areas                                                                                       |
