---
'@loomwork/board-ui': minor
'@loomwork/orca-plugin': minor
---

Extract the framework-free Kanban and list board UI from `@loomwork/orca-plugin` into `@loomwork/board-ui` (`packages/board-ui`):

- Introduce `mountBoard(root, host)` with `BoardHost` (`mode: 'sidebar' | 'editor'`, `transport.request` / `transport.subscribe`, and capability-gated `actions.openExternal`, `openWorktree`, `focusWorkerChat`, `openBoard`), zero runtime dependencies, and zero Orca references.
- Switch all UI styles to `--lw-*` theme tokens with built-in light/dark defaults and standalone `@loomwork/board-ui/themes/light.css` and `dark.css` stylesheets.
- Refactor `@loomwork/orca-plugin` `src/panel` and `src/editor` into thin Orca host entries wired through `src/host/` (mapping `--orca-*` tokens onto `--lw-*`) while keeping worker handlers, manifest, and bundles unchanged in behaviour.
