# ADR-0003 · Epic → Ticket → Plan, with the plan persisted in the ticket

- **Status:** Proposed · **Date:** 2026-12-06

## Context
In Fivold a ticket was a spec, and the worker planned internally. FIV-0005
showed three problems:
- the plan was invisible before 130 files changed;
- the work could not be resumed if a session died;
- XL tickets produced PRs too big to review.

## Decision
- Epics (optional) group tickets.
- A ticket is one reviewable PR, size at most L.
- The worker writes its plan as a checklist inside the ticket and checks tasks
  through the CLI; Log and Report sections complete it.
- New states `planning` and `plan-review`. Size L requires plan approval.
- A **verified Definition of Ready** gates `ready`.
- **WIP limits** cap parallel work.

## Alternatives
- **Small tickets only:** more parallelism, but far more orchestration and
  scattered context.
- **Keep spec-only tickets:** the three problems stay.

## Consequences
The classic epic/story/subtask model, adapted to agents without memory.
Fivold's backlog needs a migration (state ids, new sections).
