# `@loomwork/board-ui`

Framework-free TypeScript Kanban and list board UI shared across Loomwork hosts (Orca plugin, localhost web board).

## Usage

```ts
import { mountBoard, type BoardHost } from '@loomwork/board-ui';

const host: BoardHost = {
  mode: 'editor',
  transport: {
    request: (method, payload) => client.request(method, payload),
    subscribe: (event, handler) => client.subscribe(event, handler),
  },
  actions: {
    openExternal: (url) => window.open(url, '_blank', 'noopener,noreferrer'),
  },
};

const board = mountBoard(document.getElementById('app')!, host);
// Later: board.unmount();
```

### Host interface

- **`mode`**: `'sidebar'` (switches between compact list below `720px` and Kanban above) or `'editor'` (full-width Kanban board).
- **`transport`**:
  - `request<T>(method, payload?)`: handles `backlog.snapshot`, `backlog.refresh`, `backlog.getUiState`, `backlog.setUiState`, `backlog.create`, `backlog.edit`, `backlog.move`, `backlog.approve`, `backlog.comment`, `backlog.convertProposal`, `backlog.selectTicket`, and `backlog.panelAck`.
  - `subscribe<T>(event, handler)`: returns an unsubscribe callback for `backlog.updated`, `backlog.prUpdated`, `backlog.agentUpdated`, `backlog.uiState`, `backlog.ticketSelected`, `theme`, and `language`.
- **`actions`**:
  - `openExternal(url)`: required; opens PR and Markdown links.
  - `openWorktree?(workspaceId)`, `focusWorkerChat?(terminalId)`, `openBoard?()`, `setLanguage?(language)`: optional; controls for omitted actions are not rendered.
- **`language?` / `resolveLanguage?` / `locale?`**: optional interface language preference (`'auto' | 'en' | 'es'`, defaulting to `'auto'`) and host locale; `'auto'` follows `locale` and falls back to `project.language`.
- **`onReady?()`**: optional callback invoked after the initial snapshot load completes.

## Styling and theme tokens

Import `@loomwork/board-ui/styles.css` in your bundler or stylesheet. It includes light and dark default values under `:where(...)` so hosts without a theme work out of the box, and hosts with a theme can override `--lw-*` tokens on `:root`:

- `--lw-background`, `--lw-foreground`, `--lw-muted`, `--lw-muted-foreground`
- `--lw-card`, `--lw-popover`, `--lw-popover-foreground`
- `--lw-border`, `--lw-input`, `--lw-ring`
- `--lw-primary`, `--lw-primary-foreground`, `--lw-secondary`, `--lw-secondary-foreground`, `--lw-accent`, `--lw-accent-foreground`, `--lw-destructive`
- `--lw-radius`, `--lw-font-sans`, `--lw-font-mono`

Standalone light and dark token presets are also exported at `@loomwork/board-ui/themes/light.css` and `@loomwork/board-ui/themes/dark.css`.

## Checks

```bash
pnpm --filter @loomwork/board-ui run lint
pnpm --filter @loomwork/board-ui run typecheck
pnpm --filter @loomwork/board-ui run test
```
