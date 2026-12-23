# @loomwork/web

## 0.2.2

### Patch Changes

- @loomwork/board-ui@0.2.2
- @loomwork/core@0.2.2

## 0.2.1

### Patch Changes

- @loomwork/board-ui@0.2.1
- @loomwork/core@0.2.1

## 0.2.0

### Minor Changes

- 956cfff: Add `loomwork board --serve`, a deployable read-only board with viewer-token sign-in, per-viewer epic or area filters, a refreshed clone of the `loomwork` branch and a Dockerfile (ADR-0009). The board UI gains a read-only flag that hides every control that writes.
- 26b0ab8: Harden the web boards: the local board (`board --web`) now sends the same Content-Security-Policy and security headers as `board --serve`, and `POST /login` in serve mode is rate limited per client address (10 failed attempts per 10 minutes, then `429` with `Retry-After`). The new `--trust-proxy` flag counts logins by `X-Forwarded-For` behind a reverse proxy. `pnpm --filter @loomwork/web run docker:check` builds the Docker image and runs its help.

### Patch Changes

- Updated dependencies [956cfff]
- Updated dependencies [09c2fea]
- Updated dependencies [8e08cb2]
- Updated dependencies [739fb68]
  - @loomwork/board-ui@0.2.0
  - @loomwork/core@0.2.0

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
