# 5. Integrations

## 5.1 GitHub Projects (`@loomwork/github`)

The read-only mirror proven in Fivold, generalised:

- owner and repository come from the `origin` remote, and the project name
  from `loomwork.yaml`;
- epics become parent issues, with their tickets as sub-issues;
- fields: State, Phase, Role, Size, Priority, Areas, Epic;
- labels `type:*`, `area:*` and `role:*`, and one milestone per phase;
- the only inbound data is merged PRs (`in-review → done` as `system`);
- concurrency is safe through the sync lock, coalescing and adoption of
  existing `[ID]` issues;
- **no GitHub Actions**: it uses the token of `gh` and works on free plans.

Automatic sync: after each write (background) and on a schedule. With Orca, the
installer creates an Orca automation whose **precheck** runs the sync and only
wakes an agent when there are warnings (no tokens spent when all is well). Without
Orca, `loomwork sync --watch` or a cron entry printed by the installer.

## 5.2 Orca (`@loomwork/orca-plugin`)

The Fivold plugin, generalised and renamed:

- sidebar panel: compact list when narrow, Kanban when wide;
- full-width board as a custom editor (`.loomwork/board.loomwork`);
- the detail opens in the sidebar, with an editor fallback;
- live agent status per card;
- packaged without symlinks (`loomwork orca package`) and installed by the
  installer, which shows the capabilities to approve;
- development uses a copy with a `-dev` id and never the installed id
  ([lesson](../lessons.md)).

Orca is also the dispatcher in Orca mode: the Orchestrator skill teaches
`worker-start`, `assign`, `send`, `reply` and `worker-release`.

## 5.3 Web board (`@loomwork/web`)

`loomwork board` starts a server on `localhost` that serves `board-ui`, the
same UI as the plugin:

- Kanban, list, detail with plan and log, proposals and drag-and-drop
  constrained by permissions;
- the browser acts as **Owner**; the server binds to `127.0.0.1` only and
  requires a random token in the URL, printed at start, against other local
  processes and DNS rebinding;
- live updates through Server-Sent Events from a file watcher on `.loomwork/`.

**Roadmap:** a deployable, read-only mode with authentication for teams or
clients ([08](08-delivery-plan.md#roadmap)).

## 5.4 Shared UI (`@loomwork/board-ui`)

Framework-free TypeScript with CSS that reads theme tokens. A host provides:

- a **transport**: Orca's `plugin.request` and events, or HTTP and SSE;
- the **theme variables**: Orca's `--orca-*`, or the web board's own light and
  dark themes;
- **host actions**: open a PR, open a worktree or chat in Orca, or links in the
  web board.

The `bundle:check` discipline from Fivold applies to every generated artifact.
