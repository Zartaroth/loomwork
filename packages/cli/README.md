# `loomwork` CLI

Standalone, bundled ESM executable for Loomwork's backlog workflow (`dist/loomwork.mjs`).

## Build and checks

```bash
pnpm --filter loomwork build         # bundles src/main.ts -> dist/loomwork.mjs
pnpm --filter loomwork bundle:check  # verifies dist/loomwork.mjs matches source
pnpm --filter loomwork test          # unit + integration tests (including pack & e2e)
```

In this monorepo, `pnpm lw <args>` runs `scripts/lw.mjs`, which invokes `dist/loomwork.mjs` (building it automatically if missing) while preserving `INIT_CWD`.

## Commands

Run `loomwork --help` to see all commands grouped by purpose:

- **Backlog:** `init` (guided installer with the `new`, `base` and `adopt` modes and optional issue import; `--yes` without prompts, `--backlog-only` for just the backlog, `--no-automation` and `--no-github` to skip the Orca automation and the GitHub Project), `upgrade` (`--yes`, `--dry-run`: migrations, agent files and the Orca plugin), `migrate`, `board`, `list`, `show`, `dor`, `brief`, `config get|set`
- **Ticket workflow:** `create`, `propose`, `approve`, `reject`, `edit`, `assign`, `move`, `start`, `plan`, `plan-submit`, `plan-approve`, `plan-reject`, `task`, `log`, `comment`, `report`, `block`, `unblock`, `review`, `request-changes`, `discard`
- **Tests:** `test`, `red`, `verify`, `unlock-test`
- **Epics:** `epic create|edit|list|show|close|discard|reopen`
- **Sync:** `sync`, `agents` (LW-0016), `orca package [--dev] [--out <dir>]`
- **Diagnostics:** `whoami`, `check`, `as <role> [--tier <tier>] -- <command...>`
