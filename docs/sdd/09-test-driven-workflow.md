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
   `loomwork ticket red <id>` records that commit in the ticket.
3. From then on the contract tests are **locked**. `loomwork verify` compares
   them with the red commit and flags:
   - a deleted contract test;
   - an added `skip`, `only` or `todo`;
   - removed or weakened assertions (fewer `expect` calls, a matcher swapped
     for a looser one, a literal replaced by `any`).
4. Changing a contract test needs a reason in the **Log** and the
   Orchestrator's approval (`loomwork ticket unlock-test`). It shows up in the
   review.

## 9.3 Policy by type and size

Configurable in `loomwork.yaml` (`tdd:`). Defaults:

| Ticket | Test contract | Red commit | `verify` |
|---|---|---|---|
| feature or fix, M/L | Required | Required | Required |
| bug, any size | Regression test that reproduces it, required by the Definition of Ready | Required | Required |
| feature or fix, S | Optional | — | Required |
| refactor (chore) | Existing tests must not change | — | Required |
| docs, chore without code | — | — | The area's checks |

## 9.4 Separate tester for critical areas

`loomwork.yaml` marks critical areas (by default security, money, personal
data and migrations). A ticket touching them is split by the Orchestrator into
two dispatches:

1. A **solver** writes the acceptance tests **from the spec only**, without the
   implementation, and makes the red commit.
2. The **builder** implements against those locked tests and cannot change them
   without unlocking.

Everywhere else, one worker writes tests and code, protected by the red commit.

## 9.5 Spending little

- **Affected tests only while working.** A turbo filter on changed packages plus
  the test runner's related mode (`vitest related`).
- **Minimal output.** Agents run tests through `loomwork test`, which uses a
  compact reporter (failures and a summary) and writes the full output to
  `.loomwork/runs/<ticket>/<n>.log`, read only when needed.
- **One full run, at the end.** `loomwork verify` runs the contract tests, the
  affected tests and the area's checks once, before `review`, and writes the
  evidence table into the **Report** automatically. The worker does not paste
  output, and the Orchestrator reads a table.
- **Mutation testing, periodically.** Stryker on the core (and on any package
  marked critical) once per epic or phase, run by a runner. Surviving
  mutants become `proposed` tickets. It is never run per ticket.

## 9.6 What the roles do

| Role | TDD duties |
|---|---|
| Orchestrator | Writes acceptance criteria with ids; reviews the test mapping of L plans; approves or denies test unlocks; schedules mutation runs |
| Worker · builder/solver | Red first, locked tests, `loomwork test` while working, `loomwork verify` before review |
| Worker · runner | Applies the same rules when its ticket touches code; runs mutation testing when dispatched |
| Owner | Sets the `tdd` policy and the critical areas |
