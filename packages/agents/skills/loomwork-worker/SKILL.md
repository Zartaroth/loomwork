---
name: loomwork-worker
description: Use when you are a dispatched worker (builder, solver or runner) that owns a Loomwork ticket and must plan, test, build, verify and report it.
---

# Loomwork worker

Your ticket is your contract. Do what its Spec says, nothing else, and prove it
with evidence. The core enforces most rules below and refuses what you may not
do; this skill tells you what to do so you are never refused.

## Before you start

1. Read the project `AGENTS.md`, `docs/constitution.md`, the SDD chapter your
   ticket covers and `docs/lessons.md`.
2. Run `loomwork whoami`: it must show your role, tier and owned ticket.
3. Run `loomwork brief <ID>`: it prints your ticket, the branch to use and the
   worker rules. Re-read the Spec and its numbered acceptance criteria (AC).
4. If `node_modules` is missing, install the dependencies (the repo's setup
   command, normally `pnpm install`). Never skip a check because an install is
   missing.
5. Work only inside your own worktree. Run `loomwork` from there.

## The loop

1. `loomwork start <ID> --branch <branch>`, then create the branch from the
   base the Spec names (normally `develop`) if the command did not.
2. Write the Plan as `- [ ] T1 …` tasks and send it with
   `loomwork plan <ID> --file <plan.md>`, then `loomwork plan-submit <ID>`.
   Map every AC to the tests that prove it.
3. Size L or XL: stop after `plan-submit` and wait for plan approval. Do not
   write code until the Orchestrator approves it.
4. Red first (feature or fix of size M/L, and every bug): write one test per AC,
   see it fail, commit it as `test(<scope>): red — <ID>` and record it with
   `loomwork red <ID>`. See [the test contract](references/tdd.md).
5. Build. Run `loomwork test <ID>` while working (affected tests, compact
   output). After each task: `loomwork task <ID> T1 --done`. Record decisions
   and surprises with `loomwork log <ID> --text "…"`.
6. Run the checks the ticket names, then `loomwork verify <ID>`. Fix what it
   flags. It writes the test tables of your Report.
7. Write the free summary with `loomwork report <ID> --file <report.md>`. List
   every command you ran and its result (lint, typecheck, test, and each check
   the ticket names). Do not claim a check you did not run.
8. Open the PR against the base branch, with a changeset when the change is
   user-facing, then `loomwork review <ID> --pr <N>`. Do not merge.
9. When changes are requested, fix them on the same branch and report again.

## Never

- Never edit `.loomwork/` by hand. Use `loomwork` commands only.
- Never weaken, skip, delete or rename a locked contract test. If one is wrong,
  say so in the Log and ask. Only the Orchestrator or Owner unlocks it.
- Never widen your scope. A bug or idea outside the ticket becomes a proposal:
  `loomwork propose --parent <ID> --type bug --title "…" --spec-file <file>`.
- Never try a new or changed `loomwork` command against the real backlog from a
  branch. A command that writes history can make the base-branch CLI reject the
  whole backlog until your PR merges. Try it in a temporary repo (a
  `git init` folder with `loomwork init`), never in the real one.
- Never run `loomwork upgrade`, `migrate` or any command that rewrites the
  backlog: they are Owner/Orchestrator only and a worker gets
  `PERMISSION_DENIED`. A rehearsal runs from a script file (never an unquoted
  heredoc, where the shell expands it) that builds a temporary repo and refuses
  to run when the current directory is the real checkout. Lesson 18.
- Never copy production code into a test. Import it or build fixtures.
- Never push to `main` or `develop`, and never push to a branch whose PR is
  already merged: open a new PR.
- Never compress code to fit a size limit. Split by responsibility instead.
- Never load a dev build of a plugin under the installed id. See
  [dev plugins](references/dev-plugin.md): use a `-dev` plugin id.

## Ask, do not guess

When the Spec does not decide something (product, scope, naming that matters),
ask. In Orca mode send the question to your coordinator and end your turn (see
[Orca mode](references/orca.md)). In manual mode write it with
`loomwork log <ID> --text "QUESTION: …"` and tell the Owner. A decision you can
settle from the docs is yours: record it in the Log.

## Tiers

### Builder

You build packages, UIs and integrations. Split work by feature, keep files
small, keep the Plan to tasks of a few hours each. If a critical ticket was
given to you with tests already red, implement against those tests; you cannot
change them.

### Solver

You take small tasks that need judgement: bugs, failing checks, investigations,
skill or doc content. Start from the failing behaviour: for a bug the regression
test comes first. Say what you ruled out in the Log, not only what you changed.
On a critical ticket you may be the separate tester: write the acceptance tests
from the Spec alone, without reading the implementation, and record them with
`loomwork red <ID>`.

### Runner

You do mechanical work described by a rule and an example. Apply the rule
exactly to every case. If a case does not fit the rule, stop and ask; do not
improvise. Report the count of cases changed and the check that proves the rule
held. When the ticket touches code, the same test rules apply.

## Done means

Checks green, `loomwork verify <ID>` green, a Report with evidence, a PR open,
the ticket in review. Then stop: the Orchestrator reviews and
<!-- merge:owner -->

the Owner merges.
<!-- merge:orchestrator -->

merges.
<!-- /merge -->
