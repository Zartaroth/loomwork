# AGENTS.md

How any agent, human or AI, works in the Loomwork repository. Read
[docs/constitution.md](docs/constitution.md) and the
[SDD](docs/sdd/README.md) chapter that covers your task before you change
anything.

## Roles in this repo

| Role             | Who                                    | Does                                                                                                                                                                           |
| ---------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Owner            | Zartaroth (human)                      | Approves designs and ADRs, merges every PR                                                                                                                                     |
| Orchestrator     | Claude Opus                            | Keeps docs, writes epics and ticket specs, dispatches, reviews. No code except the cases in [SDD §3.3](docs/sdd/03-roles-and-workflow.md#33-when-the-orchestrator-writes-code) |
| Worker · builder | Antigravity · Gemini 4 Hydrogen (high) | Builds packages, UIs, integrations                                                                                                                                             |
| Worker · solver  | Claude Sonnet                          | Small tasks that need judgement                                                                                                                                                |
| Worker · runner  | Claude Haiku                           | Mechanical work described by a rule and an example                                                                                                                             |

The workflow is in [SDD §3](docs/sdd/03-roles-and-workflow.md), and the
mistakes not to repeat are in [docs/lessons.md](docs/lessons.md).

## Rules

1. **The SDD rules.** If code and SDD disagree, fix one of them in the same PR.
2. **Everything from the root.** One pnpm workspace and one lockfile; run
   package scripts with `pnpm --filter <pkg> run <script>` or through turbo.
3. **Git flow.** `feature/*` from `develop`, merged by PR. `release/*` and
   `hotfix/*` end in `main` with a `vX.Y.Z` tag. Never push to `main` or
   `develop`.
4. **Conventional Commits in English**, scoped to the package
   (`feat(core): …`, `fix(web): …`, `docs: …`).
5. **Changesets.** Every user-facing change adds one (`pnpm changeset`).
6. **Your ticket is your contract.** Move it only with the CLI. Never edit
   `.loomwork/` by hand. Out-of-scope findings become proposals.
7. **Evidence.** Your report lists each command you ran and its result:
   `pnpm lint`, `pnpm typecheck`, `pnpm test`, and every check your ticket names.
8. **Tests first** ([SDD §9](docs/sdd/09-test-driven-workflow.md)). For a feature
   or fix of size M/L and for every bug, write the acceptance or regression
   tests first, see them fail, and commit them (`test(<scope>): red — LW-NNNN`).
   Do not weaken, skip or delete them afterwards: if one is wrong, say so in your
   report or ask. Run only affected tests while working, with a compact
   reporter, and the full checks once before review.
9. **Clean code, small files, folders by feature.** A source file stays under
   450 lines (`max-lines`), and a file near the limit is a sign to split it by
   responsibility, never to compress it: no merged functions, one-line export
   lists or removed blank lines to fit. Group modules by feature
   (`tdd/`, `epics/`, `commands/`…), not in flat folders of twenty files. A
   real exception (a table, a generated file) uses
   `/* eslint-disable max-lines -- <reason> */` and the reviewer must accept it.
10. **Ask, don't guess.** Product and scope decisions the spec leaves open go to
    the Orchestrator (`orca orchestration ask` in Orca mode).

## Testing

A test that spawns a process (the CLI, git through it, a script) never reaches the Owner's
real Orca, GitHub or backlog ([lessons](docs/lessons.md) #17):

- Build the env with `createIsolatedEnv` from `@loomwork/config/test-env`, never from
  `process.env` (no spread, no `env: process.env`). It gives a temporary HOME, a PATH that
  holds only symlinks to `node`, `git` and `sh` (ask for more with `tools`), and no `ORCA_*`,
  `GH_*`, `GITHUB_*` or `LOOMWORK_*` variable beyond the ones it sets on purpose.
- In the CLI tests use `isolatedCliEnv({ orca: 'fake' | 'absent' })` (`packages/cli/src/__tests__/support`):
  `fake` is a logging Orca that answers from the real fixtures; in core tests use
  `isolatedCoreEnv` (`packages/core/src/test-support`).
- `no-raw-env-spawn.test.ts` fails when a test file that spawns reads `process.env` into the
  child. A line that really must read it carries `// isolated-env: allow — <reason>`.
- Check a change with a logging fake `orca-ide` and `gh` first on PATH: both logs must stay empty.
- **Browser layout suite:** `pnpm test:layout` (`pnpm --filter @loomwork/web run test:layout`) runs the Playwright geometry suite in `packages/web/layout-tests/` against the real bundled board page at 280, 320, 360, 420, 720, 1280 and 1600 px in light and dark themes (requires Chromium, e.g. `pnpm --filter @loomwork/web exec playwright install chromium`). `pnpm test` runs unit and integration tests without a browser.

## Backlog

Loomwork's own backlog lives on the `loomwork` orphan branch, checked out as
`.loomwork/`, with its configuration in `.loomwork/loomwork.yaml`. Workers run
`pnpm lw` **from their own worktree** (Owner and Orchestrator run from the main
checkout; manual mode uses `LOOMWORK_ROLE` / `LOOMWORK_TIER`):

```bash
pnpm lw whoami                         # resolved role, tier, owned ticket and rule
pnpm lw board                          # columns and the WIP counter
pnpm lw show LW-0007                   # your ticket: its spec is your brief
pnpm lw brief LW-0007                  # self-contained worker brief (--json too)
pnpm lw as orchestrator -- show LW-0007  # manual mode role override (never raises a worker)
pnpm lw config get tdd.checks.core     # read loomwork.yaml by dotted key
pnpm lw config set tdd.checks.core '["pnpm lint"]'  # update & commit config (Owner/Orchestrator)
pnpm lw dor LW-0007                    # Definition of Ready checklist (--json), no move
pnpm lw create --title "…" --type feature --role builder [--critical true|false]
pnpm lw edit LW-0007 --role solver     # update ticket role (--spec-file, --epic, --critical…)
pnpm lw assign LW-0007 --dispatch ctx_… [--worktree /path/to/wt]
pnpm lw start LW-0007                  # when you begin (ready → planning), within WIP limits
pnpm lw start LW-0007 --force          # Owner only: start over the WIP limit (recorded)
pnpm lw plan LW-0007 --file plan.md    # write Plan tasks (- [ ] T1 …)
pnpm lw plan-submit LW-0007            # submit Plan (→ plan-review / in-progress)
pnpm lw task LW-0007 T1 --done         # check off a Plan task (--undone to uncheck)
pnpm lw log LW-0007 --text "…"         # append a timestamped Log entry
pnpm lw test LW-0007 [--all]            # run affected tests (compact output + .loomwork/runs/ log)
pnpm lw red LW-0007 [--commit <sha>]   # record red commit and contract tests (HEAD default)
pnpm lw verify LW-0007                 # check locks, run contract/affected tests & area checks, write Report tables
pnpm lw unlock-test LW-0007 --file <p> --reason "…"  # Orchestrator/Owner: unlock a contract test
pnpm lw report LW-0007 --file rep.md   # write Report free summary (preserves verify tables)
pnpm lw review LW-0007 --pr 12         # move to in-review (enforces Report, tdd policy, and separate tester on critical tickets)
pnpm lw mutation-import report.json --parent LW-0007 [--max 10] [--min-survivors 3]  # propose solver chore tickets from Stryker JSON report
pnpm lw edit LW-0007 --spec-file s.md  # update Spec (owner/orchestrator)
pnpm lw edit LW-0007 --epic EPIC-01     # link ticket to epic (or --epic none; owner/orchestrator)
pnpm lw list --epic EPIC-01            # filter tickets by epic
pnpm lw propose --parent LW-0007 --type bug --title "…" --spec-file f.md
pnpm lw epic create --title "…" [--phase N] [--sdd path#anchor] [--body-file f.md]
pnpm lw epic edit EPIC-01 [--title "…"] [--phase N] [--sdd path#anchor] [--body-file f.md]
pnpm lw epic list [--status open]      # list epics with progress (done/total)
pnpm lw epic show EPIC-01              # epic detail, tickets by status, progress
pnpm lw epic close EPIC-01             # close when all tickets are done/discarded
pnpm lw epic discard EPIC-01 --reason "…"
pnpm lw epic reopen EPIC-01            # reopen closed or discarded epic
```

`move <id> ready` checks the Definition of Ready and `start` the WIP limits
([SDD §4.5–4.6](docs/sdd/04-backlog-model.md#45-definition-of-ready)); both are
configured in the `dor` and `wip` sections of `loomwork.yaml`.

Remaining Spanish CLI messages will be translated in LW-0031.
