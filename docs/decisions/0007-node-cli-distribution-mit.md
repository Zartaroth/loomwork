# ADR-0007 · Distributed as a Node CLI, MIT licence

- **Status:** Proposed · **Date:** 2026-12-06

## Decision

- One published package, `loomwork`, run with `npx loomwork init` once it is
  on npm.
- Until then, the CLI is built from source: clone the repository, run
  `pnpm install && pnpm build`, and run
  `node <clone>/packages/cli/dist/loomwork.mjs init` from the target
  repository.
- MIT licence.

## Alternatives

- **`curl | sh`:** works without Node, but it is more fragile and less trusted.
- **Apache-2.0:** more formal; not needed.

## Consequences

Node ≥ 22 is required on the developer's machine. Before the npm release,
pnpm is required as well.

## Amendment (2026-12-23)

The first version said `npx github:Zartaroth/loomwork init` would work while
the repository is private. The smoke test (LW-0021) showed it cannot: the
root package is private and has no `bin`, `dist/` is not committed, and the
CLI depends on `workspace:*` packages that npm cannot resolve. Making it work
would mean committing the bundle, so the decision now says "build from source
until the npm release".
