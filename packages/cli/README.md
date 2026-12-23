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
- **Diagnostics:** `whoami`, `check`, `metrics`, `as <role> [--tier <tier>] -- <command...>`

## Flow metrics

`loomwork metrics [--since <date>] [--group role|epic|phase|size|type] [--json]` reads the
history of every ticket and reports lead time (created → done), cycle time (first
`in-progress` → done), review rounds (`request-changes`), plan rejections (`plan-reject`),
blocked time and throughput per week (Monday UTC). Each group shows the median and p85 of the
times; discarded tickets are left out and counted apart. `--since` keeps tickets done on or
after the date (or created on or after it, if not done). The default table groups by role;
`--json` prints `{ ok, metrics }` with a `version` field (currently `1`) and per-ticket detail.
Tokens per role are not reported: the tools do not expose them in a way Loomwork can read.
