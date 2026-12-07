# AGENTS.md

How any agent, human or AI, works in the Loomwork repository. Read
[docs/constitution.md](docs/constitution.md) and the
[SDD](docs/sdd/README.md) chapter that covers your task before you change
anything.

## Roles in this repo

| Role | Who | Does |
|---|---|---|
| Owner | Zartaroth (human) | Approves designs and ADRs, merges every PR |
| Orchestrator | Claude Opus | Keeps docs, writes epics and ticket specs, dispatches, reviews. No code except the cases in [SDD §3.3](docs/sdd/03-roles-and-workflow.md#33-when-the-orchestrator-writes-code) |
| Worker · builder | Antigravity · Gemini 4 Hydrogen (high) | Builds packages, UIs, integrations |
| Worker · solver | Claude Sonnet | Small tasks that need judgement |
| Worker · runner | Claude Haiku | Mechanical work described by a rule and an example |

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
   `.loomwork/` (or `.backlog/` during the bootstrap) by hand. Out-of-scope
   findings become proposals.
7. **Evidence.** Your report lists each command you ran and its result:
   `pnpm lint`, `pnpm typecheck`, `pnpm test`, and every check your ticket names.
8. **Ask, don't guess.** Product and scope decisions the spec leaves open go to
   the Orchestrator (`orca orchestration ask` in Orca mode).

## Backlog during the bootstrap

Until the Loomwork CLI builds in this repo (ticket LW-0001), the backlog is
managed with Fivold's CLI, run from this repository's root:

```bash
FIVOLD=~/Proyectos/SoftwareDeveloper/fivold-platform
alias lw="$FIVOLD/tools/backlog/node_modules/.bin/tsx $FIVOLD/tools/backlog/src/cli/main.ts"
lw board · lw show LW-0001 · lw start LW-0001 · lw review LW-0001 --pr 3
```
