# ADR-0009 · Deployable read-only board with token sign-in

- **Status:** Proposed · **Date:** 2026-12-23

## Context

The local web board (`loomwork board --web`) binds to `127.0.0.1`, acts as the
Owner and uses one random token per run. Teams and clients want to see the
board without a clone, an agent or write access
([SDD 08 §8.2](../sdd/08-delivery-plan.md#82-roadmap-after-v01)).

## Decision

- A new mode, `loomwork board --serve`, runs the same `@loomwork/web` server
  for deployment: it binds to `0.0.0.0` (or `--host`), and it is
  **read-only**. The RPC methods that write are not registered, and the UI
  hides every control that writes.
- It reads a **clone of the `loomwork` branch** (`--source <git-url>` or a local
  path). It refreshes with `git fetch` and a fast-forward on an interval
  (`--refresh`, default 60 s), plus an optional webhook endpoint that triggers
  a refresh. It never commits or pushes.
- **Sign-in with named viewer tokens.** The operator lists viewers in
  `LOOMWORK_BOARD_VIEWERS` (or a file) as `name:sha256(token)`. The token is
  exchanged at `/login` for an `HttpOnly`, `Secure`, `SameSite=Strict` session
  cookie signed with `LOOMWORK_BOARD_SECRET`. There are no passwords and no
  user database. Revoking a viewer means removing the line and restarting.
- Optional **per-viewer filters**: a viewer can be limited to some epics or
  areas (for a client), set next to its token.
- It ships as a **Dockerfile** in `packages/web` plus documented environment
  variables. Loomwork does not host it and does not choose a provider.
- The `Host` check, CSP and security headers stay as they are. Running behind
  a TLS proxy is required, and the docs say so.

## Alternatives

- **OIDC / GitHub sign-in:** better for large teams, but it adds an identity
  provider dependency. It can be added later behind the same session layer.
- **Static export (HTML snapshot):** simplest, but it has no live updates and
  no per-viewer filtering.
- **Making the local board listen on the network:** it acts as the Owner, so
  this is rejected.

## Consequences

`@loomwork/web` gains a server mode with its own tests for the read-only
surface (every write method must answer `405`). Viewer tokens are secrets that
the operator manages. The board shows the backlog as of the last refresh, not
the working tree.
