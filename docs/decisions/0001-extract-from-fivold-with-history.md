# ADR-0001 · Extract the backlog from Fivold, keeping its history

- **Status:** Proposed · **Date:** 2026-12-06

## Context
The backlog core, CLI, GitHub sync and Orca plugin were designed and proven in
`fivold-platform` (`tools/backlog`, `tools/orca-backlog`, Fivold ADR-0059). The
Owner wants that workflow for any project.

## Decision
Create `Zartaroth/loomwork` from those paths with `git filter-repo`, keeping
their 18 commits and renaming paths to `packages/core` and
`packages/orca-plugin`. Fivold's design and ADR are kept in `docs/origin/`.
Once v0.1 is released, Fivold removes `tools/` and adopts Loomwork.

## Alternatives
- **Start from scratch:** cleaner, but it repeats proven work and loses the
  reviews behind it.
- **Copy without history:** fast, but it loses traceability.

## Consequences
Commit messages and early docs are in Spanish and reference Fivold. Phase 0
renames the packages and phase 1 removes the Fivold hardcodes.
