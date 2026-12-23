# @loomwork/web

## 0.1.0

### Minor Changes

- 06a97c6: Add the local web board server (`@loomwork/web`) and `loomwork board --web [--port <n>] [--no-open]`:

  - Extract host-neutral snapshot building, `applyDorToTransitions`, and the `backlog.*` mutation dispatcher into `@loomwork/board-ui/backend` (`packages/board-ui/src/backend/`), and wire `@loomwork/orca-plugin` worker handlers/snapshot through it.
  - Implement `@loomwork/web` (`packages/web`) using Node `http` bound strictly to `127.0.0.1`, with `Host` DNS-rebinding protection (`403`), random session token verification (`401`), RPC `POST /api/<method>`, and debounced `.loomwork/` file watching over SSE (`backlog.updated`).
  - Add `--web`, `--port <n>`, and `--no-open` to `loomwork board` while keeping plain `loomwork board` as the terminal summary, embedding the built web board page inside `dist/loomwork.mjs` with zero runtime dependencies.

### Patch Changes

- Updated dependencies [fab97b7]
- Updated dependencies [3ac9cc1]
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
- Updated dependencies [06a97c6]
  - @loomwork/core@0.1.0
  - @loomwork/board-ui@0.1.0
