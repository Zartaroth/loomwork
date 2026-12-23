# Review checklist

Run through it for every PR. Quote evidence; do not trust a summary.

## Process

- [ ] The Report lists each command the worker ran and its result.
- [ ] Red commit: `test(<scope>): red — <ID>` exists, came before the code, and
      `loomwork show <ID>` records it.
- [ ] `loomwork verify <ID>` is green after the last code commit. No locked test
      was deleted, skipped or weakened; any unlock has a reason in the Log.
- [ ] On a critical ticket, the red commit was written by a different dispatch
      than the implementation.
- [ ] Lint, typecheck, tests and every `bundle:check` are green. Generated
      artifacts were regenerated, not hand-edited.
- [ ] A user-facing change has a changeset; commits follow Conventional Commits
      with the package scope.

## Scope and quality

- [ ] Only the paths in "May edit" changed; nothing in "Must not".
- [ ] Every acceptance criterion is covered by a test that would fail without it.
- [ ] Source files stay under the line limit and are grouped by feature. Code
      compressed to fit a limit is rejected.
- [ ] Tests import production code or build fixtures; they never copy it.
- [ ] Docs and code agree. If they disagree, one is fixed in the same PR.

## Outcome

- Ready: summarise for the Owner in a few lines, with the PR link.
- Not ready: `loomwork request-changes <ID> --reason "…"` with a numbered list.
- Out-of-scope findings become proposals, not extra work in this PR.
