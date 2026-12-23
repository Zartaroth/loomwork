# `@loomwork/web`

Localhost HTTP and Server-Sent Events server hosting `@loomwork/board-ui` for `loomwork board --web`, and the deployable read-only mode behind `loomwork board --serve` (see [Deploy](#deploy)).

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

## Deploy

`loomwork board --serve` ([ADR-0009](../../docs/decisions/0009-deployable-read-only-board.md))
runs the same page and read API as a **read-only** board for teams and clients. It shows a
clone of the `loomwork` branch; it never commits or pushes, every write RPC method answers
`405`, and the UI hides the controls that write. The local `--web` board is unchanged.

```bash
loomwork board --serve --source https://github.com/<owner>/<repo>.git \
  [--host 0.0.0.0] [--port 8080] [--cache-dir <dir>] [--refresh 60] \
  [--viewers-file <file>] [--session-hours 12] [--trust-proxy]
```

The server speaks plain HTTP and the session cookie is `Secure`: **always run it behind a TLS
proxy**. It accepts any `Host` header, so the proxy is what decides the public host name.

### Variables

| Variable                     | Required | Meaning                                                                                     |
| ---------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| `LOOMWORK_BOARD_SECRET`      | yes      | Signs the session cookies (HMAC-SHA256). At least 32 bytes. Changing it signs everyone out. |
| `LOOMWORK_BOARD_VIEWERS`     | yes\*    | One viewer per line: `name:sha256hex[:filter]`. \*Or pass `--viewers-file`.                 |
| `LOOMWORK_BOARD_HOOK_SECRET` | no       | Bearer token of `POST /hooks/refresh`. Without it the hook does not exist (`404`).          |

Git credentials for a private `--source` are the container's own (a token in the URL, a
deploy key or a credential helper); the server never prints them.

### Viewers and tokens

A viewer is a name and the sha256 of a token. Generate a token and its line like this:

```bash
token=$(openssl rand -hex 32)
echo "token: $token"                       # give this to the viewer, keep it secret
echo "alice:$(printf %s "$token" | sha256sum | cut -d' ' -f1)"   # macOS: shasum -a 256
```

Add an optional filter to limit a viewer (a client, say) to some tickets:

```text
alice:<sha256hex>
acme:<sha256hex>:epics=EPIC-01,EPIC-02
design:<sha256hex>:areas=web,board-ui
```

The API and the live stream only carry the matching tickets. Revoke a viewer by removing its
line and restarting. Viewers sign in at `/login` with the token; the session lasts
`--session-hours` and `POST /logout` ends it.

### Refresh

The clone is fetched and fast-forwarded every `--refresh` seconds (default 60; `0` turns the
interval off). To see a push at once, call the hook from CI or a GitHub webhook relay:

```bash
curl -X POST -H "Authorization: Bearer $LOOMWORK_BOARD_HOOK_SECRET" https://board.example.com/hooks/refresh
```

Each refresh that changes the tree emits `backlog.updated` to every open board.

### Docker

```bash
docker build -f packages/web/Dockerfile -t loomwork-board .   # from the repository root
docker run -p 8080:8080 \
  -e LOOMWORK_BOARD_SECRET="$(openssl rand -hex 32)" \
  -e LOOMWORK_BOARD_VIEWERS="alice:<sha256hex>" \
  -e LOOMWORK_BOARD_HOOK_SECRET="$(openssl rand -hex 16)" \
  loomwork-board --source https://github.com/<owner>/<repo>.git
```

The image is `node:22-slim` with `git`, runs as a non-root user and has
`ENTRYPOINT loomwork board --serve`, so the flags go after the image name.

To check that the Dockerfile still builds (not part of `pnpm test`; it prints `skipped` when
`docker` is missing):

```bash
pnpm --filter @loomwork/web run docker:check
```

It builds the image and runs `loomwork board --serve --help` in it.

### Reverse proxy (Caddy)

```caddyfile
board.example.com {
  reverse_proxy 127.0.0.1:8080 {
    flush_interval -1   # keep the live (SSE) stream unbuffered
  }
}
```

With nginx, add `proxy_buffering off;` to the `location` that proxies to the board.

### Security notes

- Responses carry a `Content-Security-Policy` (only the page's own inline script is allowed),
  `X-Content-Type-Options`, `Referrer-Policy` and `X-Frame-Options`.
- Tokens are compared by their sha256 in constant time; the cookie is `HttpOnly; Secure;
SameSite=Strict; Path=/` and expires server-side.
- `POST /login` is rate limited per client address, in memory: the 11th failed attempt within
  10 minutes gets `429` with `Retry-After`, and the address stays blocked until the window
  passes. Behind a proxy, pass `--trust-proxy` so the address is the last `X-Forwarded-For`
  entry (the one your proxy appended); without it that header is ignored. Never pass it when
  the board is reachable without the proxy, or clients could choose their own address.
- The local `--web` board sends the same CSP and headers.

## Checks

```bash
pnpm --filter @loomwork/web run build
pnpm --filter @loomwork/web run bundle:check
pnpm --filter @loomwork/web run lint
pnpm --filter @loomwork/web run typecheck
pnpm --filter @loomwork/web run test
```
