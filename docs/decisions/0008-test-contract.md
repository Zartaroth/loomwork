# ADR-0008 · Test contract: tests first, locked, cheap to run

- **Status:** Proposed · **Date:** 2026-12-06

## Context
Agents perform best against a verifiable target, tend to weaken tests to make
them pass, and spend most testing tokens running suites and reading their
output. The Owner asked for TDD that prevents errors without wasting tokens or
time.

## Decision
- Acceptance criteria with ids in the spec, mapped to tests in the plan.
- A **red commit** records the contract tests, which are then **locked**:
  `loomwork verify` flags deletions, skips and weakened assertions, and
  changing them requires the Orchestrator's approval.
- The policy goes by type and size: required for feature and fix of size M/L,
  regression test first for every bug, optional for S.
- A **separate tester** (a solver writing tests from the spec only) applies only
  to critical areas.
- Agents run affected tests only, with a compact reporter. `verify` runs once
  and writes the Report. Mutation testing runs once per epic or phase, never
  per ticket.

## Alternatives
- **Strict TDD everywhere:** it wastes effort on trivial tickets.
- **Evidence only, at the end:** it loses the verifiable target from the start.
- **Always a separate tester:** it doubles dispatches and coordination cost.

## Consequences
The core grows `ticket red`, `ticket unlock-test`, `test` and `verify`. The
weakened-assertion detection is heuristic: it flags, it does not prove, and
the Orchestrator decides.
