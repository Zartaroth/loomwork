# ADR-0004 · Hybrid project documentation

- **Status:** Proposed · **Date:** 2026-12-06

## Context
Agents need durable memory, with clear ownership of who changes what.

## Decision
Every project gets:
- a **constitution** (Owner);
- an **SDD** by chapters (Orchestrator);
- **ADRs**, proposed by the Orchestrator and accepted by the Owner;
- **lessons** (Orchestrator, as a retrospective);
- **AGENTS.md**;
- and the ticket spec, plan, log and report.

Workers read everything and only propose changes.

## Alternatives
- **Pure Spec Kit** (spec/plan/tasks per feature): it duplicates the backlog.
- **Minimal** (AGENTS.md and tickets): agents lose context in larger projects.

## Consequences
The templates ship in several languages, and the installer drafts them.
