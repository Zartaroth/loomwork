# The test contract for workers

Source: the project SDD chapter on the test-driven workflow.

## Red commit

1. Write the contract tests from the acceptance criteria (AC) of the Spec. One
   test per AC, named `AC<n>: …`.
2. Run them. They must fail for the right reason (missing behaviour), not
   because of a typo or a missing import.
3. Commit only the tests: `test(<scope>): red — <ID>`.
4. Run `loomwork red <ID>`. It records the commit and the test files.

From then on the tests are locked. `loomwork verify <ID>` compares them with the
red commit and flags a deleted file, an added skip or only, fewer `expect(`
calls, or a weaker matcher.

## Working green

- `loomwork test <ID>` runs the affected tests with compact output and saves the
  full log. `loomwork test <ID> --all` runs the full test command.
- Run the full checks once before review, not after every edit.
- If a locked test is wrong, do not edit it. Write the reason in the Log and ask
  the Orchestrator for `loomwork unlock-test`.

## Critical tickets

A ticket in a critical area needs a separate tester: the worker who wrote the red
commit cannot be the one who moves the ticket to review. If you wrote the red
tests, stop after recording them and report; another worker implements.

## Mutation findings

When a mutation report shows surviving mutants, propose chore tickets with
`loomwork mutation-import`; do not fix them inside an unrelated ticket.
