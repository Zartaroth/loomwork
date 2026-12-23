# loomwork

## 0.2.2

### Patch Changes

- 348d51e: The Orca plugin manifest now carries the release version, so `loomwork orca package` reports it and `loomwork upgrade` reinstalls the plugin after a release.

## 0.2.1

### Patch Changes

- 70903a4: `agents sync` and `agents check` accept a project's own `CLAUDE.md` or `GEMINI.md` that already has an `@AGENTS.md` line: it is kept as is (also with `--force`) instead of reported as a conflict.

## 0.2.0

### Minor Changes

- 956cfff: Add `loomwork board --serve`, a deployable read-only board with viewer-token sign-in, per-viewer epic or area filters, a refreshed clone of the `loomwork` branch and a Dockerfile (ADR-0009). The board UI gains a read-only flag that hides every control that writes.
- 09c2fea: Add `loomwork metrics`: lead time, cycle time, review rounds, plan rejections, blocked time and weekly throughput from the backlog history, grouped by role, epic, phase, size or type (`--since`, `--group`, `--json`).
- 3b49115: `loomwork agents sync` and `init --tools` now also generate instructions and rules for Windsurf, Aider and Zed.
- 739fb68: `upgrade` and `migrate` are Owner/Orchestrator only (a worker gets `PERMISSION_DENIED`; `--dry-run` stays open). They run pre-flight checks first (git identity, clean backlog worktree, no lock held), migration 0001 rolls back on failure, and `origin/backlog` is kept unless you pass `--delete-legacy-remote`.
- 26b0ab8: Harden the web boards: the local board (`board --web`) now sends the same Content-Security-Policy and security headers as `board --serve`, and `POST /login` in serve mode is rate limited per client address (10 failed attempts per 10 minutes, then `429` with `Retry-After`). The new `--trust-proxy` flag counts logins by `X-Forwarded-For` behind a reverse proxy. `pnpm --filter @loomwork/web run docker:check` builds the Docker image and runs its help.

### Patch Changes

- 8e08cb2: Fix `verify` failing with "maxBuffer length exceeded" after a rebase on large histories: the patch-id search now covers only `<base>..HEAD` and streams `git log -p` into `git patch-id`. `red` re-records a red commit that a rebase rewrote.
- ee352f3: Prepare the package for npm: public manifest with repository, homepage, bugs, keywords and `publishConfig.access`, and a release guide for the Owner (`docs/release.md`).

## 0.1.0

### Minor Changes

- fab97b7: Add `loomwork agents sync` and `loomwork agents check`: generate the skills and instructions of Claude Code, Codex, Antigravity/Gemini CLI, Cursor and GitHub Copilot from one source, fill the `loomwork:agents` block of `AGENTS.md`, and fail on drift. Add the optional `agents.tools` setting to `loomwork.yaml`.
- 43bb2a7: `loomwork init` is now the guided installer: it checks git, Node and `gh`, detects AI tools, Orca, GitHub and the package manager, interviews the Owner for a new project, proposes a roster, and writes the backlog, the template docs, the agent files, `.gitignore` and (in Orca mode) `orca.yaml`, without overwriting any existing file. `init --yes` runs the same flow without prompts, and `init --backlog-only` keeps the old behaviour, which is also what `init` does without a terminal.
- 666de75: `loomwork init` now has all three modes: **new** (full interview with a goal and phases, draft docs with `status: draft`, and a first ticket for the Orchestrator), **from a base** (`--base <git-url|path>`: copies the base without `.git` or overwriting files, keeps its `AGENTS.md`, ADRs and docs and adds Loomwork's around them) and **adopt** (surveys the README, docs, ADRs and manifests and puts the survey in the first ticket). `--mode` scripts the choice, and `--yes` picks adopt for a repository that already has files. `--import-issues` imports open GitHub issues as `proposed` tickets; approving one links it to its issue, and the sync then prefixes that issue's title with `[ID]`. Tickets get an optional `importedFrom` field for this.
- ab6041b: Ship the bundled `loomwork` CLI package (`packages/cli`, `dist/loomwork.mjs`) with zero runtime dependencies, grouped `--help`, `--version`, `brief <id>`, `as <role> [--tier <tier>] -- <command...>`, `config get|set` backed by `@loomwork/core`, `agents`/`orca` placeholders, and `scripts/lw.mjs` running the bundled binary while preserving `INIT_CWD`.
- 2529927: Extract the GitHub Projects integration into `@loomwork/github`, sync epics as parent issues with tickets linked as sub-issues (persisting `github.issue` in epic frontmatter), add language-aware Project fields including `Epic` with in-place field/label/milestone renames, and add migration `0005-english-github-fields` to translate `github.fieldIds` keys to English.
- d2ab7ca: The installer now sets up Orca and GitHub: in Orca mode it packages the plugin into `.loomwork-cache/` and installs it (it never approves capabilities: it prints the exact `--approve` command for the Owner) and creates the `Loomwork · sync` automation (`--no-automation` skips it); with the `project` scope it runs `sync --init` and reports the Project URL (`--no-github` skips it). Add `loomwork upgrade [--yes] [--dry-run] [--json]` to run pending migrations, regenerate the agent files with a diff and reinstall the plugin when its version changed.
- 108f561: Rename the Orca plugin to Loomwork (`loomwork` / `loomwork-dev`), bundle its standalone worker, and ship `loomwork orca package`:

  - Update plugin identity (`id: "loomwork"`, `name: "Loomwork"`, `.loomwork/board.loomwork`, `loomworkPath`, English titles/descriptions, and `LOOMWORK_DISABLE_SYNC` resolving `<repo>/node_modules/.bin/loomwork` then `PATH`).
  - Bundle `src/worker.ts` into standalone `worker/worker.mjs` (covered by `bundle:check`) and update `board-ui` / `core` `.gitignore` references to `.loomwork` and `board.loomwork`.
  - Implement `loomwork orca package [--dev] [--out <dir>]` in `loomwork` CLI carrying the built plugin runtime assets inside the published package, transforming `--dev` manifests to `loomwork-dev` / `Loomwork (dev)`, verifying zero symlinks, and printing capabilities for approval.

- 40fec3e: Allow `verify <id>` to run checks and record `### Evidence` without a red commit when the ticket's TDD policy is `optional` or `none` (SDD §9.5): skips the contract lock check and contract tests, runs `testCommand` and deduplicated area checks once, writes `Test contract: no red commit (policy <p>)` and `### Evidence` into `## Report`, appends a verification result entry to `## Log`, leaves the `tdd` frontmatter field absent, and updates `formatVerifyResult` to format no-red verification output. Tickets with `required` policy without a red commit continue to be refused.
- 06a97c6: Add the local web board server (`@loomwork/web`) and `loomwork board --web [--port <n>] [--no-open]`:

  - Extract host-neutral snapshot building, `applyDorToTransitions`, and the `backlog.*` mutation dispatcher into `@loomwork/board-ui/backend` (`packages/board-ui/src/backend/`), and wire `@loomwork/orca-plugin` worker handlers/snapshot through it.
  - Implement `@loomwork/web` (`packages/web`) using Node `http` bound strictly to `127.0.0.1`, with `Host` DNS-rebinding protection (`403`), random session token verification (`401`), RPC `POST /api/<method>`, and debounced `.loomwork/` file watching over SSE (`backlog.updated`).
  - Add `--web`, `--port <n>`, and `--no-open` to `loomwork board` while keeping plain `loomwork board` as the terminal summary, embedding the built web board page inside `dist/loomwork.mjs` with zero runtime dependencies.

### Patch Changes

- 4d794b6: Reorganize `packages/core`, `packages/cli`, and `packages/orca-plugin` sources and tests into feature folders with `index.ts` barrels, split files larger than 400 lines by responsibility, preserve `@loomwork/core`'s exact public API exports, rebuild plugin and CLI bundles, and fix the remaining Spanish assign status label in the CLI.
- ce7e58b: User-facing messages are now in English everywhere: CLI output and help, backlog errors and check findings, backlog commit messages and plugin texts. Only state and field labels stay translatable through `project.language` (`en` or `es`).
- 764cd02: `loomwork init` now writes the chosen tools to `agents.tools` in `loomwork.yaml`, so `agents check` and `upgrade` no longer treat the Cursor files that init created as stale.
- a7a0c41: `loomwork sync --init` now takes `.sync.lock` like `sync` does, so a background sync can no longer run in the middle of an init. Init waits for a running sync (up to 60 s), exits non-zero with a "sync is running" message on timeout, and runs one sync pass for requests coalesced meanwhile. `--dry-run` takes no lock.
- 28ce7e6: Translate remaining CLI confirmation labels and formatters to English, and add `en`/`es` i18n dictionaries to the Orca plugin panel driven by `project.language` resolved in the worker snapshot.
- a937f38: User-facing messages now tell people to run `loomwork …` instead of `pnpm lw …`, and the generated `.loomwork/README.md` uses English placeholders (`<PREFIX>`).
