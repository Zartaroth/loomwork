# ADR-0007 · Distributed as a Node CLI, MIT licence

- **Status:** Proposed · **Date:** 2026-12-06

## Decision
- One published package, `loomwork`, run with `npx loomwork init`, or
  `npx github:Zartaroth/loomwork init` while the repo is private.
- MIT licence.

## Alternatives
- **`curl | sh`:** works without Node, but it is more fragile and less trusted.
- **Apache-2.0:** more formal; not needed.

## Consequences
Node ≥ 22 is required on the developer's machine.
