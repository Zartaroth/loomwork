---
'@loomwork/web': minor
'@loomwork/board-ui': minor
'@loomwork/orca-plugin': minor
'loomwork': minor
---

Add the local web board server (`@loomwork/web`) and `loomwork board --web [--port <n>] [--no-open]`:

- Extract host-neutral snapshot building, `applyDorToTransitions`, and the `backlog.*` mutation dispatcher into `@loomwork/board-ui/backend` (`packages/board-ui/src/backend/`), and wire `@loomwork/orca-plugin` worker handlers/snapshot through it.
- Implement `@loomwork/web` (`packages/web`) using Node `http` bound strictly to `127.0.0.1`, with `Host` DNS-rebinding protection (`403`), random session token verification (`401`), RPC `POST /api/<method>`, and debounced `.loomwork/` file watching over SSE (`backlog.updated`).
- Add `--web`, `--port <n>`, and `--no-open` to `loomwork board` while keeping plain `loomwork board` as the terminal summary, embedding the built web board page inside `dist/loomwork.mjs` with zero runtime dependencies.
