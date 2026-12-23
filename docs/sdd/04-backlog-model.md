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
importedFrom: { issue, url } # optional: a proposal imported from a GitHub issue
plan: { approved: true, by: orchestrator, at: … } # only size L
history: […]
comments: […]
---

## Spec ← Orchestrator: objective, context, changes, scope, done when

## Plan ← Worker: - [ ] T1 … (checked through the CLI)

## Log ← Worker and Orchestrator: progress notes, questions, decisions

## Report ← Worker: evidence table at review time
```

`importedFrom` is set only on proposals the installer imports from open GitHub
issues. It is not a sync reference: `github` stays `null` while the ticket is a
proposal, so a rejected import never touches the original issue. Approving the
proposal (`proposed → backlog`) copies `importedFrom.issue` into `github`, and
from then on the sync adopts that issue: it prefixes the title with `[ID]` and
manages its labels.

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

Every transition into `ready` (`move <id> ready` from `backlog`, and the moves
back to `ready` from `planning`, `plan-review`, `in-progress` or `blocked`) is
rejected with `DOR_FAILED` unless all the rules below hold. The refusal lists
**every** failing rule at once, not only the first:

- **sections** — the Spec has each required section as a `###` heading, not
  empty. Headings match case-insensitively and without punctuation
  (`### Done when:` → `done-when`), and by leading words (`### Context to read`
  satisfies `context`);
- **done-when** — "Done when" has at least one checkbox;
- **acceptance-ids** — when `requireAcceptanceIds`, "Done when" has at least one
  acceptance criterion with an id (`- [ ] AC1 …`) and no id is repeated. Other
  checkboxes are process items (red commit first, checks green, PR with a
  changeset) and are allowed;
- **size** — S, M or L (an XL is refused: split it);
- **deps** — every dependency is `done`;
- **role** — the ticket role exists in the roster;
- **bug-regression-test** — when `bugNeedsRegressionTest`, a `bug` names its
  regression test in "Done when" (the tests policy of
  [09](09-test-driven-workflow.md)).

When pending dependencies are the only failure of `backlog → ready`, the error
stays `DEPENDENCY_NOT_MET`.

The rules are configured in `loomwork.yaml`; every key is optional and these are
the defaults when the `dor` section or a key is missing:

```yaml
dor:
  requiredSections: [objective, context, scope, done-when]
  requireAcceptanceIds: true
  bugNeedsRegressionTest: true
```

`lw dor <id>` (also `--json`) prints the checklist without moving the ticket, so
a spec can be fixed before `move`. `lw check` warns (`DOR_NOT_MET`), without
failing, about tickets already in `ready` that do not meet the DoR, so backlogs
created before these rules keep working. The Orca panel shows a warning badge on
those tickets, lists the failing rules in the detail panel and disables the drop
into `ready` with the reason.

## 4.6 WIP limits

A ticket is **active** in `planning`, `plan-review` or `in-progress`. `start`
(`ready → planning`) is rejected with `WIP_LIMIT`, naming the active tickets,
when it would exceed either limit:

```yaml
wip:
  maxActive: 4 # whole backlog (the number Orca recommends for parallel workers)
  maxActivePerActor: 2 # per assignee
```

Both keys are optional, with the defaults above. The per-actor limit groups
tickets by assignee: its dispatch, else its session, else its worktree; an
unassigned ticket counts for the actor that started it.

The Owner can pass `--force` (`start <id> --force` or `move <id> planning
--force`) to go over the limit; the history entry records `forced: true` and the
limits it exceeded. Nobody else can use `--force`.

`lw board` and the Orca board header show the counter (`WIP 3/4`), and
`lw check` warns (`WIP_OVER_LIMIT`) when the backlog is already over a limit.

## 4.7 Storage guarantees

Kept from Fivold: one commit per operation with a Conventional Commit message,
a background push with retry, a write lock with `O_EXCL` and staleness, a
separate sync lock with coalescing, and `loomwork check`. `check` validates the
schema, dependencies, cycles, history coherence and roles, and now also the
plan and section ownership.

History is forward compatible: an entry whose `action` this version does not
know (written by a newer Loomwork, e.g. a worker dogfooding a command from its
branch) is accepted when the action matches `^[a-z][a-z-]*$`. It is kept
byte-for-byte, extra fields included, when any command writes the ticket back;
`check` reports it as an `UNKNOWN_HISTORY_ACTION` warning, never an error, and
follows its `to` when it names a valid state.

## 4.8 Flow metrics

`loomwork metrics` computes flow metrics from the `history` of each ticket; it
writes nothing. Per ticket: lead time (`created` → last move to `done`), cycle
time (first move to `in-progress` → `done`), review rounds (moves
`in-review` → `in-progress`, i.e. `request-changes`), plan rejections (moves
`plan-review` → `planning`, i.e. `plan-reject`) and blocked time (time in
`blocked`; a ticket blocked now counts until now). Per group (`role`, `epic`,
`phase`, `size` or `type`): the median and p85 (nearest rank) of lead and cycle
time, the average review rounds over the done tickets, and totals. Throughput
counts done tickets per week (Monday, UTC). Discarded tickets are left out and
counted apart. `--since <date>` keeps tickets done on or after it (or created
on or after it, when not done). `--json` has a `version` field, bumped on any
breaking change of its shape.

Tokens per role are not measured: the tools do not expose them in a way
Loomwork can read today.
