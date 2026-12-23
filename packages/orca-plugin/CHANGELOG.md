# @loomwork/orca-plugin

## 0.2.2

### Patch Changes

- 348d51e: The Orca plugin manifest now carries the release version, so `loomwork orca package` reports it and `loomwork upgrade` reinstalls the plugin after a release.

## 0.2.1

## 0.2.0

## 0.1.0

### Minor Changes

- 3ac9cc1: Extract the framework-free Kanban and list board UI from `@loomwork/orca-plugin` into `@loomwork/board-ui` (`packages/board-ui`):

  - Introduce `mountBoard(root, host)` with `BoardHost` (`mode: 'sidebar' | 'editor'`, `transport.request` / `transport.subscribe`, and capability-gated `actions.openExternal`, `openWorktree`, `focusWorkerChat`, `openBoard`), zero runtime dependencies, and zero Orca references.
  - Switch all UI styles to `--lw-*` theme tokens with built-in light/dark defaults and standalone `@loomwork/board-ui/themes/light.css` and `dark.css` stylesheets.
  - Refactor `@loomwork/orca-plugin` `src/panel` and `src/editor` into thin Orca host entries wired through `src/host/` (mapping `--orca-*` tokens onto `--lw-*`) while keeping worker handlers, manifest, and bundles unchanged in behaviour.

- c186e06: Add critical-area separate-tester enforcement and periodic mutation-report import (SDD §9.4–§9.5):

  - Configure `tdd.criticalAreas` (validated against `fields.areas`, default `[]`) and per-ticket `critical: true | false` overrides (`--critical` in `create`/`edit`), surfaced by `show`, `dor`, and the Orca plugin board cards and detail drawer.
  - Record `tdd.red: { sha, by, dispatch }` on `red` (while retaining backward-compatible parsing for legacy string `red` records) and refuse `review` on critical `required` tickets when called by the same dispatch or manual actor.
  - Add `@stryker-mutator/core` and `@stryker-mutator/vitest-runner` devDependencies in `@loomwork/core` with `stryker.config.json`, `pnpm --filter @loomwork/core mutation`, and idempotent `mutation-import <report.json> --parent <id> [--max 10] [--min-survivors 3]` proposing `solver` `chore` tickets for surviving mutants.

- e735ffa: Enforce a Definition of Ready on every transition into `ready` (required Spec sections, "Done when" with at least one acceptance criterion `AC<n>` and unique ids, size S/M/L, dependencies done, role in the roster, and a regression test for bugs), refusing with `DOR_FAILED` and every failing rule listed; add WIP limits on `start` (`WIP_LIMIT`, total and per assignee) with an Owner-only `--force` recorded in history. Both are configured in the now-typed `dor` and `wip` sections of `loomwork.yaml`, with defaults when missing. Add `lw dor <id>` (`--json`), WIP counters in `lw board`, and `check` warnings (`DOR_NOT_MET`, `WIP_OVER_LIMIT`). The Orca plugin shows `WIP n/max` in the board header and a DoR warning badge with the failing rules on `ready` tickets.
- ca08495: Rename ticket state identifiers to English (`proposed`, `backlog`, `ready`, `planning`, `plan-review`, `in-progress`, `blocked`, `in-review`, `done`, `discarded`), add the `planning` and `plan-review` states with size-based `plan-submit` and `plan-approve`/`plan-reject` CLI commands, bump `loomwork.yaml` to `schemaVersion: 2` with built-in English/Spanish column labels, add migration `0002-english-states` (marking pre-existing history entries with `rules: v1`), and update the Orca plugin columns, transitions, and vendor bundle.
- 99deb0d: Add optional epics (`.loomwork/epics/EPIC-<nn>.md`) with lossless codec, sequential id allocation from epic files (leaving `next-id` for tickets only), `ticket.epic` assignment and proposal inheritance, owner/orchestrator-only `epic` CLI commands (`create`, `edit`, `list`, `show`, `close`, `discard`, `reopen`), `--epic` support on `create`/`edit`/`list`/`show`, computed progress (`done / non-discarded`), `check` validation and ready-to-close warnings, and `@loomwork/orca-plugin` epic chips on cards plus epic id/title in the detail drawer.
- d6612f5: Replace hardcoded Fivold actor names (`titular`, `opus`, `agy`, `sonnet`, `haiku`, `sistema`) with generic roles (`owner`, `orchestrator`, `worker`, `system`) and dynamic roster tiers (`worker:<tier>`), fail-closed 5-step identity resolution (`worktree` → `orca-worker` → `env` `LOOMWORK_ROLE`/`LOOMWORK_TIER` → `orca-session` → `main-checkout`), `ticket.role` replacing `ticket.agent` (`--role` flags on CLI), `assignee.worktree` recorded by `assign` / `assign --worktree`, `whoami` reporting role/tier/ownedTicketId/rule, migration `0004-generic-roles` (schemaVersion 4, dropping `fields.agents`), GitHub mirror `role:<role>` labels and Project field options, and `@loomwork/orca-plugin` UI displaying roles with roster tool/model tooltips.
- c535d88: Replace `backlog.yaml` and `.backlog/` (branch `backlog`) with versioned `loomwork.yaml` v1 (`schemaVersion`, `project.language`, `roster`, `orca`, and reserved `wip`/`dor`/`tdd` sections) stored on branch `loomwork` in `.loomwork/`. Add an idempotent migrations framework (`pnpm lw migrate [--dry-run] [--language]`), migration `0001-backlog-to-loomwork`, write refusal on older schema versions, and `--language` / `--roster` flags on `init`.
- bbf8961: Implement the test contract workflow (SDD §9.2–§9.3, ADR-0008): typed `tdd` configuration (`testFilePatterns` and `policy` by ticket type and size), `red <id> [--commit <sha>]` to record the red commit and contract test files, `verify <id>` lock-check heuristics (deleted/renamed files, added `.skip`/`.only`/`.todo`/`xit`/`xdescribe`, fewer `expect(` calls, and weakened matchers, with `git patch-id` rebase resolution) writing a `### Test contract` table into `## Report` and recording `tdd.verified`, Orchestrator/Owner-only `unlock-test <id> --file <path> --reason "…"` logged in history and `## Log`, `review` TDD policy enforcement (`required`/`optional`/`none`), `check` validation and `TDD_MISSING_RED` warnings, and Orca plugin detail drawer display of the red commit, contract tests, and last `verify` result.
- b728172: Split ticket bodies into four owned canonical H2 sections (`## Spec`, `## Plan`, `## Log`, `## Report`), enforce section ownership and `T<n>` / Log formats in `@loomwork/core` (`edit --spec-file`, `plan`, `task --done/--undone`, `log`, `report`, `comment` alias, `plan-submit` and `review` gates, `check` validation and done-with-open-tasks warnings), add `0003-ticket-sections` migration (`schemaVersion: 3`, moving frontmatter `comments` into `Log` and dropping `comments`), mirror Spec plus `Plan: done/total tasks` to GitHub issues, and update `@loomwork/orca-plugin` detail drawer and bundles to show all four sections, read-only Plan progress, and Log timeline.
- 2f02001: Ticket prefix, areas and phases come from `backlog.yaml` instead of Fivold's hardcoded vocabulary. `init` accepts `--name`, `--prefix`, `--areas` and `--phases <file.yaml>` and writes neutral defaults otherwise. `pnpm lw` now runs against the repository it is called from.
- b089c89: Monorepo foundation
- 108f561: Rename the Orca plugin to Loomwork (`loomwork` / `loomwork-dev`), bundle its standalone worker, and ship `loomwork orca package`:

  - Update plugin identity (`id: "loomwork"`, `name: "Loomwork"`, `.loomwork/board.loomwork`, `loomworkPath`, English titles/descriptions, and `LOOMWORK_DISABLE_SYNC` resolving `<repo>/node_modules/.bin/loomwork` then `PATH`).
  - Bundle `src/worker.ts` into standalone `worker/worker.mjs` (covered by `bundle:check`) and update `board-ui` / `core` `.gitignore` references to `.loomwork` and `board.loomwork`.
  - Implement `loomwork orca package [--dev] [--out <dir>]` in `loomwork` CLI carrying the built plugin runtime assets inside the published package, transforming `--dev` manifests to `loomwork-dev` / `Loomwork (dev)`, verifying zero symlinks, and printing capabilities for approval.

- 06a97c6: Add the local web board server (`@loomwork/web`) and `loomwork board --web [--port <n>] [--no-open]`:

  - Extract host-neutral snapshot building, `applyDorToTransitions`, and the `backlog.*` mutation dispatcher into `@loomwork/board-ui/backend` (`packages/board-ui/src/backend/`), and wire `@loomwork/orca-plugin` worker handlers/snapshot through it.
  - Implement `@loomwork/web` (`packages/web`) using Node `http` bound strictly to `127.0.0.1`, with `Host` DNS-rebinding protection (`403`), random session token verification (`401`), RPC `POST /api/<method>`, and debounced `.loomwork/` file watching over SSE (`backlog.updated`).
  - Add `--web`, `--port <n>`, and `--no-open` to `loomwork board` while keeping plain `loomwork board` as the terminal summary, embedding the built web board page inside `dist/loomwork.mjs` with zero runtime dependencies.

### Patch Changes

- ddb9064: History accepts actions written by a newer Loomwork: an unknown action matching `^[a-z][a-z-]*$` is kept byte-for-byte (extra fields included) when a command writes the ticket back, and `check` reports it as an `UNKNOWN_HISTORY_ACTION` warning instead of refusing the ticket (LW-0030).
- 4d794b6: Reorganize `packages/core`, `packages/cli`, and `packages/orca-plugin` sources and tests into feature folders with `index.ts` barrels, split files larger than 400 lines by responsibility, preserve `@loomwork/core`'s exact public API exports, rebuild plugin and CLI bundles, and fix the remaining Spanish assign status label in the CLI.
- ce7e58b: User-facing messages are now in English everywhere: CLI output and help, backlog errors and check findings, backlog commit messages and plugin texts. Only state and field labels stay translatable through `project.language` (`en` or `es`).
- 28ce7e6: Translate remaining CLI confirmation labels and formatters to English, and add `en`/`es` i18n dictionaries to the Orca plugin panel driven by `project.language` resolved in the worker snapshot.
