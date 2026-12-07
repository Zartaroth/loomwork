# 4. Backlog model

Inherited from Fivold ([origin design](../origin/backlog-design-fivold.md)) and
extended with epics, plans, the planning states, a verified Definition of
Ready and WIP limits ([ADR-0003](../decisions/0003-epic-ticket-plan.md)).

## 4.1 Hierarchy

| Level               | What it is                                                                                                      | Written by          |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------- |
| **Epic** (optional) | A feature or a slice of a phase. Groups tickets and links the SDD section it implements. Progress = its tickets | Orchestrator        |
| **Ticket**          | One reviewable pull request. Maximum size **L**: an XL must be split                                            | Orchestrator (spec) |
| **Plan**            | The ticket's tasks, as a checklist inside the ticket                                                            | Worker              |

Classic equivalents: epic → user story → subtasks. The difference is that the
plan is **persisted**, so any agent can resume the ticket.

## 4.2 Files

```
.loomwork/                 worktree of the orphan branch `loomwork`
├─ loomwork.yaml           configuration (§2.4), schema version
├─ next-id                 ticket counter only (epic ids come from the files in epics/)
├─ epics/EPIC-03.md
├─ tickets/LW-0007.md
└─ README.md               "do not edit by hand"
```

A ticket is YAML front matter plus Markdown sections:

```markdown
---
id: LW-0007
epic: EPIC-03
title: …
type: feature # feature | bug | fix | chore | docs | spike
phase: 1
area: [api]
role: builder # builder | solver | runner | orchestrator | owner
size: M # S | M | L   (XL is rejected by Definition of Ready)
priority: high
status: in-progress
deps: [LW-0005]
parent: null
assignee: { dispatch, session, worktree } # Orca mode / --worktree; null when unassigned
branch: feature/…
pr: 44
github: { issue, item }
plan: { approved: true, by: orchestrator, at: … } # only size L
history: […]
comments: […]
---

## Spec ← Orchestrator: objective, context, changes, scope, done when

## Plan ← Worker: - [ ] T1 … (checked through the CLI)

## Log ← Worker and Orchestrator: progress notes, questions, decisions

## Report ← Worker: evidence table at review time
```

The core owns the front matter and the checkboxes. Section bodies change only
through CLI commands (`ticket plan`, `ticket task done T2`, `ticket log`,
`ticket report`), so permissions apply to each section.

## 4.3 States

| State         | Column      | Meaning                                           |
| ------------- | ----------- | ------------------------------------------------- |
| `proposed`    | Proposals   | Asked by a worker, waiting for approval           |
| `backlog`     | Backlog     | Accepted, spec not ready                          |
| `ready`       | Ready       | Passes the Definition of Ready, dependencies done |
| `planning`    | Planning    | The worker is writing its plan                    |
| `plan-review` | Plan review | Size L: the plan waits for the Orchestrator       |
| `in-progress` | In progress | Executing the plan                                |
| `blocked`     | Blocked     | Stopped, with a mandatory reason                  |
| `in-review`   | In review   | PR open, waiting for the Orchestrator             |
| `done`        | Done        | PR merged, or closed by the Owner                 |
| `discarded`   | Discarded   | Will not be done, with a mandatory reason         |

Labels are translated to the project language; the identifiers stay in English.
Fivold's Spanish state ids are migrated (`listo` → `ready`, …).

## 4.4 Permissions

As in Fivold, plus the new actions:

| Action                                                | Owner | Orchestrator     | Worker (own ticket)                 |
| ----------------------------------------------------- | ----- | ---------------- | ----------------------------------- |
| Create epic or ticket, edit spec                      | ✓     | ✓                | —                                   |
| Propose (bug, fix, feature, chore, docs)              | ✓     | ✓                | ✓ → `proposed`, parent = own ticket |
| Approve or reject a proposal                          | ✓     | ✓                | —                                   |
| `ready → planning` (start)                            | ✓     | ✓                | ✓                                   |
| Write and edit the plan; check tasks; log             | ✓     | ✓                | ✓                                   |
| `planning → plan-review` (L) or `→ in-progress` (S/M) | ✓     | ✓                | ✓                                   |
| Approve the plan (`plan-review → in-progress`)        | ✓     | ✓                | —                                   |
| Block and unblock; `→ in-review` with PR; report      | ✓     | ✓                | ✓                                   |
| Request changes (`in-review → in-progress`)           | ✓     | ✓                | —                                   |
| Back to `ready` (unassign); reopen a discarded ticket | ✓     | ✓                | —                                   |
| `→ done`                                              | ✓     | auto (PR merged) | —                                   |
| Discard                                               | ✓     | ✓                | —                                   |

Permission depends strictly on the resolved role (`owner`, `orchestrator`,
`worker`, `system`), never on tool or model names. A project may define custom
worker tiers in `roster` (recorded in history/log as `worker:<tier>`) without
code changes. A worker inside a linked worktree with no owned ticket
(`ownedTicketId: null`) can only read (`show`, `list`, `board`, `whoami`,
`check`).

## 4.5 Definition of Ready

`→ ready` is rejected, with the failing rules listed, unless:

- the spec has the sections the configuration requires (by default objective,
  context, scope and "done when", each non-empty);
- "done when" has at least one checkbox;
- the size is not XL;
- every dependency is `done`;
- the role is set and exists in the roster;
- the tests policy of [09](09-test-driven-workflow.md) is met. The acceptance
  criteria have ids, and a `bug` names the regression test to write.

Rules are configurable per project in `loomwork.yaml`.

## 4.6 WIP limits

`loomwork.yaml` sets a maximum of tickets in `planning`, `plan-review` or
`in-progress`, per actor and in total (default 4, the number Orca recommends
for parallel workers). `start` beyond the limit is rejected with the reason;
the boards show the counters.

## 4.7 Storage guarantees

Kept from Fivold: one commit per operation with a Conventional Commit message,
a background push with retry, a write lock with `O_EXCL` and staleness, a
separate sync lock with coalescing, and `loomwork check`. `check` validates the
schema, dependencies, cycles, history coherence and roles, and now also the
plan and section ownership.
