---
name: loomwork-owner-guide
description: Use when the human Owner of a Loomwork project asks what to approve, how to read the board, or how to change the roster, the WIP limits or the tdd policy.
---

# Loomwork owner guide

This skill is advice for the human Owner, from any agent. It explains what only
the Owner decides and how to see the state of the work. Do not take these
decisions for the Owner; show them the options and the command.

## What the Owner decides

- Priorities, and the product and scope questions the Orchestrator escalates.
- The constitution, the SDD and every ADR (they change only through a PR).
- The roster: which tool and model fills each role.
- The `tdd` policy and the critical areas.

<!-- merge:owner -->

- Merging every pull request. Nobody else merges.

The Orchestrator drafts and reviews; the Owner approves and merges.
<!-- merge:orchestrator -->

- Who merges: this project lets the Orchestrator merge after its review
  (`workflow.merge: orchestrator`). You keep the right to take it back.

The Orchestrator drafts, reviews and merges; the Owner approves designs and ADRs.
<!-- /merge -->

## Read the board

- `loomwork board` shows the columns and the WIP counter (for example
  `WIP 3/4`); `loomwork board --web` starts the local web board.
- `loomwork list` filters tickets; `loomwork show <ID>` shows one with its Spec,
  Plan, Log, Report and history.
- `loomwork epic list` and `loomwork epic show <EPIC>` show progress by epic.
- `loomwork check` validates the backlog and warns about tickets in `ready`
  that no longer meet the Definition of Ready, and about WIP over the limit.
- `loomwork whoami` shows who the core thinks you are. Run it from the main
  checkout, not from a worker's worktree.

## Review and merge

A ticket reaches `in-review` with a PR, a Report with evidence and a green
`loomwork verify`. Before it is merged, read the Orchestrator's summary and check:

- the PR targets the base branch (`develop`), never `main` directly;
- the checks are green and the Report lists the commands that were run;
- a user-facing change has a changeset;
- scope matches the ticket.

<!-- merge:owner -->

Merge in the Git host. The sync marks the ticket done. Release branches end in
`main` with a version tag.
<!-- merge:orchestrator -->

The Orchestrator merges in the Git host after its review. The sync marks the
ticket done. Release branches end in `main` with a version tag, and you approve
them.
<!-- /merge -->

## Change the roster, WIP and tdd policy

Read before you write, and prefer changing configuration with commands:

- `loomwork config get roster` and `loomwork config set <key> '<json>'`. Only
  the Owner or the Orchestrator can set a value; it is committed on the backlog
  branch.
- Changing the AI of a worker role is one command:
  `loomwork roster set <role> <tool> [--model m] [--effort e]`. It refuses a tool
  Loomwork does not know, warns when the tool is not installed, drops the model
  of the previous brand, regenerates the instructions (`agents sync`) and lists
  the files it changed. `loomwork roster show` prints the roster. It applies from
  the next dispatch. The orchestrator is changed with a handover (ADR-0011), not with `roster set`.
- Substitutes: `roster.<role>.fallback` is an ordered list of `{ tool, model?,
effort? }`. When a limit runs out, `loomwork roster fallback <role>` names the
  first installed one and `--use` applies it; the AI it replaces goes to the end of
  the list, so you can go back. Set the list with
  `loomwork config set roster.<role>.fallback '[{"tool":"<tool>"}]'`. Nothing
  switches by itself.
- Who merges: `loomwork config set workflow.merge '"orchestrator"'` (default
  `"owner"`), then `loomwork agents sync` so every instruction says it.
  `agents.tools` lists extra tools beyond the roster.
- WIP limits: `loomwork config get wip`. Only you can start a ticket over the
  limit: `loomwork start <ID> --force`; the history records it.
- Definition of Ready: `loomwork config get dor` (required sections, whether
  acceptance ids are required, whether a bug needs a regression test).
- Test policy: `loomwork config get tdd`. `tdd.policy` sets, by ticket type and
  size, whether tests are required, optional or none. `tdd.criticalAreas` lists
  the areas where a separate tester must write the tests first.

Say what a change costs: a stricter policy means more red commits and slower
tickets; a looser one means less protection.

## Unlock a test

A worker may not change a locked contract test. The Orchestrator or you can run
`loomwork unlock-test <ID> --file <path> --reason "…"` when the test is wrong or
the spec changed. Ask why before approving.

## Never do by hand

- Never edit `.loomwork/`: use `loomwork` commands, or the backlog loses its
  history guarantees.
- Never push to `main` or `develop`; use PRs.
- Never restart a worker's work in its worktree; ask the Orchestrator to
  request changes.
