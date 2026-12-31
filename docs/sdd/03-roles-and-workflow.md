# 3. Roles and workflow

Loomwork follows the **orchestrator–workers** pattern described by Anthropic:
a central agent breaks work down, delegates it to workers and synthesises
their results. A human Owner sits above it
([ADR-0002](../decisions/0002-orchestrator-workers-roles.md)).

## 3.1 Roles

| Role | Who | Does | Never |
|---|---|---|---|
| **Owner** | Human | Sets priorities, approves the constitution, designs and ADRs, merges pull requests, closes work without a PR | — |
| **Orchestrator** | The strongest model available | Keeps the SDD, ADRs and lessons up to date; writes epics and ticket specs; dispatches; reviews every PR and plan; answers workers | Writes code, except where delegating costs more ([3.3](#33-when-the-orchestrator-writes-code)); merges |
| **Worker · builder** | A strong coding model | Builds: modules, screens, refactors, integrations | Changes scope; edits docs outside its ticket |
| **Worker · solver** | A mid-size reasoning model | Small tasks that need judgement: bugs, failing checks, investigations | Same |
| **Worker · runner** | A fast, cheap model | Large, mechanical work described by a rule and an example | Improvises when the rule does not fit: it asks |

The **roster** in `loomwork.yaml` maps each role to a tool and a model. For
example, Fivold uses Claude Opus (orchestrator), Antigravity with Gemini
(builder), Claude Sonnet (solver) and Claude Haiku (runner). The installer
proposes a roster from the tools it detects.

## 3.2 The life of a ticket

```mermaid
sequenceDiagram
  autonumber
  participant O as Owner
  participant Or as Orchestrator
  participant W as Worker
  participant B as Backlog (core)
  Or->>B: create ticket with spec (backlog)
  Or->>B: ready (Definition of Ready checked)
  Or->>W: dispatch (worktree + ticket as brief)
  Or->>B: assign
  W->>B: start → planning
  W->>B: write plan (tasks, AC → tests)
  alt size L
    Or->>B: approve plan
  end
  W->>B: red commit (contract tests fail) → in progress
  W->>B: green: check tasks, log; verify writes Report
  W-->>Or: ask (when the spec does not decide)
  W->>B: review --pr N
  Or->>W: request changes (same worker)
  Or->>O: OK + review summary
  O->>B: merge PR → sync marks done
```

## 3.3 When the Orchestrator writes code

Only when delegating costs more or ends worse:

- the fix is one or two lines, already located during review;
- the change needs reasoning that does not fit in a spec, and the analysis is
  already done;
- a worker failed twice on the same thing and the cause is clear.

The pull request says so.

## 3.4 Communication

- **Orca mode.** Orca's mailbox: `ask`, `reply`, `send`, `worker_done`. The
  Orchestrator never polls and never reads a worker's terminal; Orca wakes it.
- **Manual mode.** The ticket's **Log** section and comments carry questions and
  answers; the Owner relays.
- **Decisions that belong to the Owner** (product, scope, money, legal) go to
  the Owner. Technical decisions the docs can settle are made by the
  Orchestrator and recorded as a ticket comment.

## 3.5 Changing the AI of a role

> Planned ([ADR-0011](../decisions/0011-role-handover.md)): each command below
> ships with its ticket in EPIC-01.

- **A worker:** `loomwork roster set builder codex`. It applies from the next
  ticket.
- **The Orchestrator:** the Owner runs `loomwork handover codex` and pastes the
  sentence it prints into the new AI, which runs `loomwork join <code>` and gets
  the relay: rules, work in progress and what is waiting. The previous one can no
  longer write.
- **A limit that runs out:** Loomwork proposes the substitute of the roster and
  the Owner confirms.

A rule agreed in a chat goes to `AGENTS.md` the same day. If it stays in the
memory of one AI, the next one will not know it.

## 3.6 Evidence

Every worker report lists the commands run and their results (constitution V).
The project's AGENTS.md defines which checks apply to which areas.
