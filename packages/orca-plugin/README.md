# `@loomwork/orca-plugin` — Loomwork Orca Plugin (Panel + Full Board)

Orca plugin providing two synchronized views of a Loomwork backlog (`.loomwork/`) backed by `@loomwork/core` and `@loomwork/board-ui`:

1. **Adaptive sidebar panel**:
   - Below **720 px**, renders a **compact list grouped by status** (collapsible groups persisted in `storage`, two-line rows with id, title, agent, size, PR, dependencies, and live agent state, plus collapsible filters).
   - From **720 px** up, renders the full Kanban board.
2. **Full-width board editor (`customEditors`)**:
   - Custom editor for `.loomwork/board.loomwork` (`.loomwork`) opening the Kanban board at full width.
   - Opened via the **Open in large view** header button or the command palette action **Loomwork: open board** (`editor.open`).
   - Clicking a card in the editor opens its detail in the sidebar panel (falling back to an in-editor drawer if the sidebar panel is hidden).

## Packaging and Installation

Orca does not allow symlinks inside a plugin folder, and `pnpm` workspaces link dependencies using symlinks. Package the plugin into a standalone, symlink-free folder using the `loomwork` CLI:

```bash
# Package to dist/orca-plugin/loomwork/ (without node_modules or symlinks)
pnpm lw orca package

# Or via the published CLI
loomwork orca package [--dev] [--out <dir>]

# Install in Orca (Orca prints the fingerprint to approve)
$ORCA_CLI_COMMAND plugin install ./dist/orca-plugin/loomwork
$ORCA_CLI_COMMAND plugin install ./dist/orca-plugin/loomwork --approve <fingerprint>

# Update an existing installation after repackaging
$ORCA_CLI_COMMAND plugin update
```

When loading or installing the plugin, Orca asks the Owner to approve `trusted-worker` execution and these capabilities:

| Capability        | Purpose                                                                                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workspace:read`  | Read the focused workspace (`workspace.readContext`) and list worktrees (`workspace.list`) to find the project of the focused workspace and the worktrees of each project. |
| `workspace:write` | Open ticket worktrees (`workspace.open`), open the full board editor (`editor.open` on `.loomwork/board.loomwork`), and focus worker terminals.                            |
| `agent:read`      | Subscribe to `agent.status.changed` and query `agents.list` for live worker status badges.                                                                                 |
| `settings:own`    | Read the `loomworkPath` and `language` settings under Settings → Loomwork.                                                                                                 |
| `storage:own`     | Persist cached GitHub PR statuses (`gh pr view`) and panel UI state across reloads.                                                                                        |

### One board per project

The plugin shows and changes only the board of the project the user is looking at:

- **The sidebar follows the focused workspace**, resolved to its main checkout (a linked worktree of a project is that project). There is no fallback to a workspace with the same branch name or to any other project that has a `.loomwork/`.
- **A project without Loomwork** gets a screen with its name, the command to set it up (`npx loomwork init`, with a copy button) and the list of the other open projects that do have a board; choosing one opens its large view. The screen has no control that writes.
- **Every snapshot has a `projectKey`**, the canonical real path of the backlog directory. Every request and event of the panel carries it. The worker resolves the service from that key (never from "the last one seen"), checks that it is the initialized backlog of an open workspace or of the `loomworkPath` pin, and otherwise refuses with `PROJECT_MISMATCH` without writing. A mutation without a key is refused.
- **The large view is bound to its own project.** `Loomwork: open board` writes the key into the (gitignored) `.loomwork/board.loomwork`, and the view keeps it for its whole life; the worker validates it on every request, so a stale or missing key shows a "reopen it from the project" message instead of another board. Updates, PR updates, UI state and ticket selection carry the key, and a surface ignores the ones that are not its own. A sidebar that moves to another project drops its modal, drag, drafts, selection and filters.
- **PR status, UI state (filters, collapsed groups) and live agents are partitioned by project**: PR #44 of two repositories are two entries, and a ticket only matches workspaces and agents of its own project. Entries saved by earlier versions without a project are dropped once (saved filters reset).
- **One watcher per watched project**, all closed when the worker is disposed.

### `loomworkPath` setting

By default (`""`), the worker locates `.loomwork/` from the focused Orca workspace. If `loomworkPath` is configured under **Settings → Loomwork**, the sidebar shows that project instead (the header names it: "Manual path: <project>"). The pin applies to the sidebar only; a large view stays bound to its own project.

## Identity (`owner`)

All panel mutations run as the explicit `owner` actor (`src/worker/identity.ts`), stripping inherited `ORCA_AGENT_SESSION_ID`, `ORCA_TERMINAL_HANDLE`, `LOOMWORK_ROLE`, and `LOOMWORK_TIER` environment variables so an Orca instance launched from a worker session cannot act as a worker.

## Development

The worker is bundled into a single standalone ESM file (`worker/worker.mjs` from `src/worker.ts`), and the panel/editor assets are bundled from `src/panel/main.ts`, `src/editor/main.ts`, and `src/host/theme.css` into `panel/` and `editor/`. After a successful mutation, the worker triggers `<repo>/node_modules/.bin/loomwork sync --quiet` (or `loomwork` on `PATH`) detached in the background; if neither exists, it skips and logs once. Set `LOOMWORK_DISABLE_SYNC=1` to disable background sync.

`bundle:check` (included in `pnpm test`) rebuilds all artifacts into a temporary directory and fails if any committed bundle is out of date:

```bash
# Rebuild worker/worker.mjs, vendor/backlog-core.mjs, panel/*, and editor/*
pnpm --filter @loomwork/orca-plugin run build

# Verify bundles match sources byte for byte
pnpm --filter @loomwork/orca-plugin run bundle:check

# Package checks
pnpm --filter @loomwork/orca-plugin run lint
pnpm --filter @loomwork/orca-plugin run typecheck
pnpm --filter @loomwork/orca-plugin run test
```

### Testing in development without overwriting the installed plugin (`loomwork-dev`)

`orca plugin dev load` replaces any installed plugin with the same `id` (`local.loomwork`). Always use `--dev`, which sets `"id": "loomwork-dev"` and `"name": "Loomwork (dev)"`:

```bash
# Package dev build to dist/orca-plugin/loomwork-dev/ (or a custom --out folder)
pnpm lw orca package --dev

# Load and unload the dev copy in Orca
$ORCA_CLI_COMMAND plugin dev load ./dist/orca-plugin/loomwork-dev --json
$ORCA_CLI_COMMAND plugin dev unload ./dist/orca-plugin/loomwork-dev --json
```
