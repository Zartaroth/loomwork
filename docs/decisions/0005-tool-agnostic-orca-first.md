# ADR-0005 · Tool-agnostic and Orca-first, with a manual mode

- **Status:** Proposed · **Date:** 2026-12-06

## Context
Orca provides worktrees, dispatching, live agent status and a plugin host, but
not every user has it.

## Decision
- The core, sync, docs and skills work with any tool.
- In **Orca mode**, the role comes from Orca's environment and dispatching uses
  `worker-start`.
- In **manual mode**, `LOOMWORK_ROLE` and `LOOMWORK_ACTOR` declare the role and
  the Owner launches the agents.
- The installer detects Orca or recommends it.
- A **local web board** offers the panel without Orca.

## Alternatives
- **Orca only:** simpler, but it excludes most users.

## Consequences
Two identity resolvers to test. The UI is shared by the plugin and the web
board through `@loomwork/board-ui`.
