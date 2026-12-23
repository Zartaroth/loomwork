# ADR-0002 · Roles follow the orchestrator–workers pattern

- **Status:** Proposed · **Date:** 2026-12-06

## Context
The terms must be recognisable to people who work with agents. Fivold used
"coordinador" and tiers named after models.

## Decision
- **Owner** (human), **Orchestrator** (AI) and **Worker** (AI), following the
  *orchestrator–workers* pattern described by Anthropic.
- Workers have three tiers by task type: **builder** (build), **solver**
  (small tasks needing judgement) and **runner** (mechanical volume).
- A per-project roster maps roles to tools and models.

## Alternatives
- **Lead / subagent:** clashes with Claude Code's built-in subagents.
- **Navigator / driver:** a pair-programming metaphor; it does not scale to
  several workers.

## Consequences
Tier names are model-agnostic; the roster changes as models change.
