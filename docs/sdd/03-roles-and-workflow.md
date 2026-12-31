# 3. Roles and workflow

Loomwork follows the **orchestrator–workers** pattern described by Anthropic:
a central agent breaks work down, delegates it to workers and synthesises
their results. A human Owner sits above it
([ADR-0002](../decisions/0002-orchestrator-workers-roles.md)).

## 3.1 Roles

| Role                 | Who                           | Does                                                                                                                                                                  | Never                                                                                                                                             |
| -------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Owner**            | Human                         | Sets priorities, approves the constitution, designs and ADRs, merges pull requests (unless `workflow.merge` gives that to the Orchestrator), closes work without a PR | —                                                                                                                                                 |
| **Orchestrator**     | The strongest model available | Keeps the SDD, ADRs and lessons up to date; writes epics and ticket specs; dispatches; reviews every PR and plan; answers workers                                     | Writes code, except where delegating costs more ([3.3](#33-when-the-orchestrator-writes-code)); merges, unless `workflow.merge` is `orchestrator` |
| **Worker · builder** | A strong coding model         | Builds: modules, screens, refactors, integrations                                                                                                                     | Changes scope; edits docs outside its ticket                                                                                                      |
| **Worker · solver**  | A mid-size reasoning model    | Small tasks that need judgement: bugs, failing checks, investigations                                                                                                 | Same                                                                                                                                              |
| **Worker · runner**  | A fast, cheap model           | Large, mechanical work described by a rule and an example                                                                                                             | Improvises when the rule does not fit: it asks                                                                                                    |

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

> [ADR-0011](../decisions/0011-role-handover.md). `loomwork roster` ships with
> LW-0062; `handover` and `join` ship with their own ticket in EPIC-01.

- **A worker:** `loomwork roster set builder codex [--model m] [--effort e]`
  (Owner and Orchestrator; `roster show` prints the roster). It refuses an
  unknown tool, warns when the tool is not installed, drops the model and effort
  of the previous brand, and regenerates the instructions as `agents sync` does,
  naming the files it changed. It applies from the next dispatch, and a dispatch
  always uses the tool, model and effort of the roster.
- **The Orchestrator:** the Owner runs `loomwork handover codex` and pastes the
  sentence it prints into the new AI, which runs `loomwork join <code>` and gets
  the relay: rules, work in progress and what is waiting. The previous one can no
  longer write.
- **A limit that runs out:** `roster.<role>.fallback` lists the substitutes in
  order (`{ tool, model?, effort? }`). `loomwork roster fallback <role>` proposes
  the first installed one and `--use` applies it: the substitute takes over, the ones skipped because they are not installed keep their place, and the AI it replaces (tool, model, effort) goes to the end of the list, so going back needs no memory (with A and [B, C], B takes over with [C, A]). Add a list with `loomwork config set roster.<role>.fallback '[{"tool":"<tool>"}]'`; an unknown tool in it is refused like in the role. Nothing switches by itself.
- **Who merges:** `workflow.merge` is `owner` (default) or `orchestrator`. The
  generated `AGENTS.md` block and the skills say it. The core still marks a
  ticket `done` when the sync sees the PR merged, whoever merged it.

A rule agreed in a chat goes to `AGENTS.md` the same day. If it stays in the
memory of one AI, the next one will not know it.

## 3.6 Evidence

Every worker report lists the commands run and their results (constitution V).
The project's AGENTS.md defines which checks apply to which areas.
