# `@loomwork/web`

Localhost HTTP and Server-Sent Events server hosting `@loomwork/board-ui` for `loomwork board --web`.

## Usage

From the CLI:

```bash
loomwork board --web [--port <n>] [--no-open] [--phase <N>]
```

Programmatically:

```ts
import { startWebBoardServer } from '@loomwork/web';

const server = await startWebBoardServer({
  cwd: process.cwd(),
  port: 4321, // optional; defaults to an ephemeral free port
});

console.log(server.url); // http://127.0.0.1:4321/?token=...
// Later:
await server.close();
```

## Endpoints and Security

- Binds strictly to `127.0.0.1` (no non-loopback interfaces).
- Rejects requests whose `Host` header is not `127.0.0.1:<port>` or `localhost:<port>` with `403`.
- Generates a random session token at start and rejects missing/invalid tokens with `401`:
  - `GET /?token=<token>` serves the self-contained `@loomwork/board-ui` page (light/dark via `prefers-color-scheme`).
  - `GET /api/events?token=<token>` streams `backlog.updated` Server-Sent Events when `.loomwork/` changes (debounced) or after mutations.
  - `POST /api/<method>` requires `Authorization: Bearer <token>` or `X-Loomwork-Token: <token>` and dispatches `backlog.*` requests through `@loomwork/board-ui/backend` as **Owner**.

## Checks

```bash
pnpm --filter @loomwork/web run build
pnpm --filter @loomwork/web run bundle:check
pnpm --filter @loomwork/web run lint
pnpm --filter @loomwork/web run typecheck
pnpm --filter @loomwork/web run test
```
