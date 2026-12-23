# @loomwork/board-ui

## 0.2.2

### Patch Changes

- @loomwork/core@0.2.2
- @loomwork/github@0.2.2

## 0.2.1

### Patch Changes

- @loomwork/core@0.2.1
- @loomwork/github@0.2.1

## 0.2.0

### Minor Changes

- 956cfff: Add `loomwork board --serve`, a deployable read-only board with viewer-token sign-in, per-viewer epic or area filters, a refreshed clone of the `loomwork` branch and a Dockerfile (ADR-0009). The board UI gains a read-only flag that hides every control that writes.

### Patch Changes

- Updated dependencies [09c2fea]
- Updated dependencies [8e08cb2]
- Updated dependencies [739fb68]
  - @loomwork/core@0.2.0
  - @loomwork/github@0.2.0

## 0.1.0

### Minor Changes

- 3ac9cc1: Extract the framework-free Kanban and list board UI from `@loomwork/orca-plugin` into `@loomwork/board-ui` (`packages/board-ui`):

  - Introduce `mountBoard(root, host)` with `BoardHost` (`mode: 'sidebar' | 'editor'`, `transport.request` / `transport.subscribe`, and capability-gated `actions.openExternal`, `openWorktree`, `focusWorkerChat`, `openBoard`), zero runtime dependencies, and zero Orca references.
  - Switch all UI styles to `--lw-*` theme tokens with built-in light/dark defaults and standalone `@loomwork/board-ui/themes/light.css` and `dark.css` stylesheets.
  - Refactor `@loomwork/orca-plugin` `src/panel` and `src/editor` into thin Orca host entries wired through `src/host/` (mapping `--orca-*` tokens onto `--lw-*`) while keeping worker handlers, manifest, and bundles unchanged in behaviour.

- 108f561: Rename the Orca plugin to Loomwork (`loomwork` / `loomwork-dev`), bundle its standalone worker, and ship `loomwork orca package`:

  - Update plugin identity (`id: "loomwork"`, `name: "Loomwork"`, `.loomwork/board.loomwork`, `loomworkPath`, English titles/descriptions, and `LOOMWORK_DISABLE_SYNC` resolving `<repo>/node_modules/.bin/loomwork` then `PATH`).
  - Bundle `src/worker.ts` into standalone `worker/worker.mjs` (covered by `bundle:check`) and update `board-ui` / `core` `.gitignore` references to `.loomwork` and `board.loomwork`.
  - Implement `loomwork orca package [--dev] [--out <dir>]` in `loomwork` CLI carrying the built plugin runtime assets inside the published package, transforming `--dev` manifests to `loomwork-dev` / `Loomwork (dev)`, verifying zero symlinks, and printing capabilities for approval.

- 06a97c6: Add the local web board server (`@loomwork/web`) and `loomwork board --web [--port <n>] [--no-open]`:

  - Extract host-neutral snapshot building, `applyDorToTransitions`, and the `backlog.*` mutation dispatcher into `@loomwork/board-ui/backend` (`packages/board-ui/src/backend/`), and wire `@loomwork/orca-plugin` worker handlers/snapshot through it.
  - Implement `@loomwork/web` (`packages/web`) using Node `http` bound strictly to `127.0.0.1`, with `Host` DNS-rebinding protection (`403`), random session token verification (`401`), RPC `POST /api/<method>`, and debounced `.loomwork/` file watching over SSE (`backlog.updated`).
  - Add `--web`, `--port <n>`, and `--no-open` to `loomwork board` while keeping plain `loomwork board` as the terminal summary, embedding the built web board page inside `dist/loomwork.mjs` with zero runtime dependencies.

### Patch Changes

- Updated dependencies [fab97b7]
- Updated dependencies [666de75]
- Updated dependencies [ab6041b]
- Updated dependencies [5baf232]
- Updated dependencies [c186e06]
- Updated dependencies [e735ffa]
- Updated dependencies [c74497e]
- Updated dependencies [ca08495]
- Updated dependencies [99deb0d]
- Updated dependencies [d6612f5]
- Updated dependencies [a69ab64]
- Updated dependencies [f7cbd48]
- Updated dependencies [ddb9064]
- Updated dependencies [8fc3ca0]
- Updated dependencies [c535d88]
- Updated dependencies [4d794b6]
- Updated dependencies [bbf8961]
- Updated dependencies [5255ff3]
- Updated dependencies [b728172]
- Updated dependencies [2f02001]
- Updated dependencies [ce7e58b]
- Updated dependencies [2529927]
- Updated dependencies [764cd02]
- Updated dependencies [b089c89]
- Updated dependencies [108f561]
- Updated dependencies [a7a0c41]
- Updated dependencies [a937f38]
- Updated dependencies [40fec3e]
  - @loomwork/core@0.1.0
  - @loomwork/github@0.1.0
