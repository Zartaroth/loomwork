# 5. Integrations

## 5.1 GitHub Projects (`@loomwork/github`)

The read-only mirror proven in Fivold, generalised:

- owner and repository come from the `origin` remote (or `loomwork.yaml`), and
  the project name from `github.projectTitle` or `<project.name> · Backlog`;
- epics become parent issues (`[<EPIC-ID>] <title>`, label `type:epic`, issue
  number stored in epic frontmatter `github.issue`), with their tickets linked
  as sub-issues (moved when a ticket changes epic, detached when cleared);
- Project v2 fields: State, Phase, Role, Size, Priority, Areas, Epic (named
  according to `project.language`: `en` or `es`, and renamed in place via
  `updateProjectV2Field` when `github.fieldIds` already records an id; `Epic`
  lists `"No epic"` / `"Sin épica"` plus open epics as `<EPIC-ID> · <title>`);
- labels `type:*` (including `type:epic`, renaming legacy `tipo:*` in place),
  `area:*` and `role:*`, and one milestone per phase (`Phase N · <name>` /
  `Fase N · <name>`, renamed in place by milestone number);
- the only inbound data is merged PRs (`in-review → done` as `system`);
- concurrency is safe through the sync lock, coalescing and adoption of
  existing `[<PREFIX>-NNNN]` and `[<EPIC-ID>]` issues;
- **no GitHub Actions**: it uses the token of `gh` via `fetch` and works on
  free plans.

Automatic sync: after each write (background) and on a schedule. With Orca, the
installer creates an Orca automation whose **precheck** runs the sync and only
wakes an agent when there are warnings (no tokens spent when all is well). Without
Orca, `loomwork sync --watch` or a cron entry printed by the installer.

## 5.2 Orca (`@loomwork/orca-plugin`)

The Loomwork Orca plugin (id `loomwork`, name `Loomwork`):

- sidebar panel (`Loomwork`): compact list when narrow, Kanban when wide;
- full-width board (`Loomwork Board`) as a custom editor (`.loomwork/board.loomwork`);
- command **Loomwork: open board**, optional `loomworkPath` setting (it pins the sidebar to one project and the header names it), and `language` setting (`auto`, `en`, or `es` under Settings → Loomwork, separate from `project.language`; `auto` follows Orca's locale and falls back to `project.language`);
- **one board per project, never another project's**: the sidebar follows the focused workspace resolved to its main checkout (a linked worktree is its project) with no fallback to other workspaces; a project without Loomwork gets a screen with its name, `npx loomwork init` and the list of the other open boards, with no control that writes; each snapshot carries a `projectKey` (canonical real path of the backlog directory) that every request and event carries back, the worker resolves the service from that key and refuses an unknown, foreign or missing one with `PROJECT_MISMATCH` without writing; the large view is bound to the key stored in its own `board.loomwork`; PR cache, UI state, live agents and worktree links are partitioned by project;
- the detail opens in the sidebar, with an editor fallback;
- live agent status per card;
- single-file worker bundle (`worker/worker.mjs`) and panel/editor bundles with no `node_modules` at runtime; background sync triggers `loomwork sync --quiet` (from `<repo>/node_modules/.bin/loomwork` or `PATH`, skipping and logging once if absent; disabled via `LOOMWORK_DISABLE_SYNC=1`);
- packaged without symlinks via `loomwork orca package [--dev] [--out <dir>]` (default `dist/orca-plugin/<id>/` under the repo root), printing the path and capabilities for Owner approval, and installed by the installer (LW-0019);
- development uses `--dev` (`id: loomwork-dev`, `name: Loomwork (dev)`) and never the installed id ([lesson](../lessons.md)).

Orca is also the dispatcher in Orca mode: the Orchestrator skill teaches
`worker-start`, `assign`, `send`, `reply` and `worker-release`.

## 5.3 Web board (`@loomwork/web`)

`loomwork board --web [--port <n>] [--no-open]` starts a server on `localhost`
that serves `board-ui`, the same UI as the plugin (plain `loomwork board` stays
the terminal column and WIP summary, and `--web` cannot be combined with
`--json`):

- Kanban, list, detail with plan and log, proposals and drag-and-drop
  constrained by permissions;
- the browser acts as **Owner** via `@loomwork/board-ui/backend`; the server
  binds to `127.0.0.1` only, rejects requests whose `Host` is not
  `127.0.0.1:<port>` or `localhost:<port>` (`403`, against DNS rebinding), and
  requires a random token generated at start (`401` when missing or invalid:
  query `?token=` on the page and SSE stream, `Authorization: Bearer <token>` or
  `X-Loomwork-Token` header on `POST /api/<method>` RPC calls);
- live updates through Server-Sent Events (`GET /api/events`, emitting
  `backlog.updated`) from a debounced file watcher on `.loomwork/`;
- an `ES / EN` interface language toggle in the header, remembered in the
  browser (`localStorage`), defaulting to `auto` (browser locale, falling back
  to `project.language`).

**One web for every project** (planned,
[ADR-0010](../decisions/0010-one-local-web-for-every-project.md)). The same
command will serve all the registered projects of the machine: a summary with
what waits for the Owner, the board of each project and its AI team. The browser
sends a `projectKey`, never a path; each project has its own service and
watcher, and a write with a foreign key is refused.

**Serve mode.** `loomwork board --serve --source <git-url|path>` runs the same
server for deployment, **read-only** and behind named viewer tokens
([ADR-0009](../decisions/0009-deployable-read-only-board.md)). It binds to
`--host` (default `0.0.0.0`) and `--port` (default 8080), shows a clone of the
`loomwork` branch refreshed every `--refresh` seconds (default 60) and on
`POST /hooks/refresh`, and never commits or pushes. Every write RPC method
answers `405` and the UI hides the controls that write. A viewer signs in at
`/login` with a token listed in `LOOMWORK_BOARD_VIEWERS` (as `sha256`, with an
optional `epics=` or `areas=` filter) and gets a signed session cookie
(`LOOMWORK_BOARD_SECRET`). It cannot be combined with `--web` or `--json`, and it
must run behind a TLS proxy. The deploy recipe is in the
[`@loomwork/web` README](../../packages/web/README.md#deploy).

## 5.4 Shared UI (`@loomwork/board-ui`)

Framework-free TypeScript with CSS that reads `--lw-*` theme tokens. A host
mounts the board via `mountBoard(root, host)` (returning `{ unmount() }`), where
`BoardHost` provides:

```ts
export interface BoardHost {
  mode: 'sidebar' | 'editor';
  transport: {
    request<T = unknown>(method: string, payload?: unknown): Promise<T>;
    subscribe<T = unknown>(event: string, handler: (payload: T) => void): () => void;
  };
  actions: {
    openExternal(url: string): void | Promise<unknown>;
    openWorktree?: (workspaceId: string) => void | Promise<unknown>;
    focusWorkerChat?: (terminalId: string) => void | Promise<unknown>;
    openBoard?: () => void | Promise<OpenBoardResponse | void>;
    openProjectBoard?: (projectKey: string) => void | Promise<OpenBoardResponse | void>;
    copyText?: (text: string) => void | Promise<unknown>;
    setLanguage?: (language: 'en' | 'es') => void | Promise<unknown>;
  };
  readOnly?: boolean;
  /** A surface bound to one project for its whole life (the large view). */
  resolveProjectKey?: () => Promise<string | null>;
  language?: 'auto' | 'en' | 'es';
  resolveLanguage?: () => Promise<'auto' | 'en' | 'es'>;
  locale?: string;
  onReady?: () => void;
}
```

- **Transport**: `request` (`backlog.snapshot`, `backlog.refresh`,
  `backlog.getUiState`, `backlog.setUiState`, `backlog.move`, `backlog.create`,
  `backlog.edit`, `backlog.approve`, `backlog.comment`, `backlog.convertProposal`,
  `backlog.selectTicket`, `backlog.panelAck`) and `subscribe` (`backlog.updated`,
  `backlog.prUpdated`, `backlog.agentUpdated`, `backlog.uiState`,
  `backlog.ticketSelected`, `theme`, `language`).
- **Interface language**: separate from `project.language` (which stays the
  language of `loomwork.yaml`, project files and the GitHub mirror). Hosts pass
  `language` / `resolveLanguage` (`auto`, `en`, `es`) and `locale`, or emit
  `language` events; `auto` uses the host/browser locale and falls back to
  `project.language`. Changing the language updates `document.documentElement.lang`
  and redraws the open view without losing unsent drafts. Known status column
  ids are translated; custom column names configured by the project are shown
  as written.
- **Project scope**: a snapshot has `projectKey` (and `active`, `project` and
  `otherBoards` for a project without a board). Every request except reads of the
  active project carries `projectKey`; `backlog.updated`, `backlog.prUpdated`,
  `backlog.agentUpdated`, `backlog.uiState` and `backlog.ticketSelected` carry it
  too. A surface bound by `resolveProjectKey` accepts only its own key; a surface
  that follows the host accepts the snapshots marked `active` and drops its modal,
  drag, drafts, selection and filters when the project changes.
- **Host actions**: `openExternal(url)` is required (PR links and Markdown
  links). Optional actions (`openWorktree`, `focusWorkerChat`, `openBoard`) only
  render their buttons when provided by the host.
- **Theme variables**: styles read `--lw-*` tokens (`--lw-background`,
  `--lw-foreground`, `--lw-muted`, `--lw-muted-foreground`, `--lw-card`,
  `--lw-popover`, `--lw-popover-foreground`, `--lw-border`, `--lw-input`,
  `--lw-primary`, `--lw-primary-foreground`, `--lw-secondary`,
  `--lw-secondary-foreground`, `--lw-accent`, `--lw-accent-foreground`,
  `--lw-destructive`, `--lw-ring`, `--lw-radius`, `--lw-font-sans`,
  `--lw-font-mono`). `@loomwork/board-ui/styles.css` includes default light and
  dark fallback palettes (and standalone `@loomwork/board-ui/themes/light.css`
  and `@loomwork/board-ui/themes/dark.css` stylesheets); hosts such as the Orca
  plugin map their own `--orca-*` tokens onto `--lw-*`, and scrollbars read
  `--lw-muted-foreground` and `--lw-background` via `scrollbar-color` /
  `scrollbar-width`.
- **Responsive layout & collapsible columns**: below `720px` in sidebar mode,
  the header splits into two rows (brand, truncated project name with full title,
  open-board and refresh on row 1; WIP, proposals and new ticket on row 2), with
  the open-board label visible from `420px` and scrollable phase tabs with
  edge-fade indicators. In Kanban mode, empty columns collapse into narrow rails
  (expanding on click or while dragging an allowed card) while non-empty columns
  share the free width; explicit column expand/collapse choices persist in
  `PanelUiState.kanbanColumnsExpanded`.

The `bundle:check` discipline from Fivold applies to every generated artifact.
