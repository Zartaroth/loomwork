# Loomwork

> Weave the work of many AI agents into one project.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node >= 22](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](package.json)
[![npm](https://img.shields.io/npm/v/loomwork.svg)](https://www.npmjs.com/package/loomwork)

English · [Español](README.es.md)

## What it is

Loomwork is a workflow plus the tools that make it stick. It keeps a
file-based backlog in your repository, enforces who may do what, gives every
AI tool the same instructions, and shows the work on a board. A strong model
designs and reviews, cheaper models build, and a human Owner decides and
merges.

## Why

Agents are good at well-defined work and weak at keeping context, coordinating
and knowing when to stop and ask. Without structure, specs get lost in chat
history, nobody can see what each agent is doing, pull requests grow until
nobody can review them, and every tool drifts on its own instructions.
Loomwork puts the specs, plans and rules in the repository, where every agent
and every person reads the same thing
([vision](docs/sdd/01-vision-and-scope.md)).

## Roles

One backlog writer enforces the roles: the core refuses what a role may not
do ([roles and workflow](docs/sdd/03-roles-and-workflow.md)).

```mermaid
flowchart TD
  Owner["Owner (human)<br/>priorities, designs, ADRs"]
  Orch["Orchestrator<br/>specs, dispatch, reviews"]
  subgraph Workers
    B["Builder<br/>modules, UIs, integrations"]
    S["Solver<br/>small tasks that need judgement"]
    R["Runner<br/>mechanical work: rule + example"]
  end
  PR["Pull request"]
  Owner -->|approves designs and ADRs| Orch
  Orch -->|dispatches a ticket| B
  Orch -->|dispatches a ticket| S
  Orch -->|dispatches a ticket| R
  B -->|opens| PR
  S -->|opens| PR
  R -->|opens| PR
  Orch -->|reviews| PR
  Owner -->|merges| PR
```

The roster in `loomwork.yaml` maps each role to a tool and a model.

## Quick start

```bash
npx loomwork init
```

Run it from the repository you want to set up. It needs Node 22 or later and
git. To pin the version for everyone, add it to the project instead:
`npm install --save-dev loomwork` (or `pnpm add -D loomwork`).

The guided installer takes you through one of three modes:

- **New:** an interview about the name, language, goal and phases.
- **From a base:** copies a template repository and keeps its docs.
- **Adopt:** scans an existing repository and can import open GitHub issues.

It writes the `loomwork` branch checked out as `.loomwork/`, the project docs
(constitution, SDD, ADRs, lessons), `AGENTS.md` with the files of each AI
tool, the skills and a `.gitignore` entry. It also sets up the Orca plugin
and the GitHub Project when they are available, and never commits outside
`.loomwork/`. Scripted runs use `loomwork init --yes`
([installer](docs/sdd/07-installer.md)).

### From source

To try unreleased changes, build the CLI (this needs pnpm) and run it from the
repository you want to set up:

```bash
git clone https://github.com/Zartaroth/loomwork.git
cd loomwork && pnpm install && pnpm build
cd /path/to/your-repo
node /path/to/loomwork/packages/cli/dist/loomwork.mjs init
```

## Daily workflow

Using it as the Owner? Start with the [usage guide](docs/guide.md).

A ticket moves through ten statuses. Only the core moves it, and each
transition checks the role, the dependencies and the Definition of Ready.

```mermaid
stateDiagram-v2
  state "proposed" as proposed
  state "backlog" as backlog
  state "ready" as ready
  state "planning" as planning
  state "plan-review" as planreview
  state "in-progress" as inprogress
  state "blocked" as blocked
  state "in-review" as inreview
  state "done" as done
  state "discarded" as discarded
  [*] --> proposed: propose
  [*] --> backlog: create
  proposed --> backlog: approve
  proposed --> discarded: reject
  backlog --> ready: Definition of Ready
  ready --> planning: start
  planning --> planreview: plan-submit (L, XL)
  planning --> inprogress: plan-submit (S, M)
  planreview --> inprogress: plan-approve
  planreview --> planning: plan-reject
  inprogress --> blocked: block
  blocked --> inprogress: unblock
  inprogress --> inreview: review
  inreview --> inprogress: request-changes
  inreview --> done: PR merged
  done --> [*]
  discarded --> [*]
```

Any open ticket can also be discarded with `loomwork discard`.

What a worker runs most (from its own worktree):

```bash
loomwork brief LW-0007          # the self-contained brief for the ticket
loomwork start LW-0007          # ready → planning
loomwork plan LW-0007 --file plan.md
loomwork task LW-0007 T1 --done # check off a plan task
loomwork log LW-0007 --text "decision and why"
loomwork verify LW-0007         # contract tests, checks and Report tables
loomwork review LW-0007 --pr 12 # → in-review
```

What an Orchestrator runs most:

```bash
loomwork create --title "…" --type feature --role builder
loomwork dor LW-0007            # Definition of Ready checklist
loomwork assign LW-0007 --dispatch ctx_…
loomwork plan-approve LW-0007
loomwork request-changes LW-0007
loomwork epic list
loomwork board
```

`loomwork whoami` shows the role the core resolved for you, and `loomwork --help`
lists every command.

## Views

- **Orca panel:** a compact list in the sidebar and a full Kanban board as an
  editor, with live agent status per card
  ([`@loomwork/orca-plugin`](packages/orca-plugin/README.md)).
- **Web board:** `loomwork board --web` serves the same UI on `localhost`,
  with live updates ([`@loomwork/web`](packages/web/README.md)).
- **GitHub Projects:** a read-only mirror with epics as parent issues,
  refreshed by `loomwork sync` ([`@loomwork/github`](packages/github/README.md)).

Plain `loomwork board` prints the column and WIP summary in the terminal.

## Agents and tools

Instructions are written once and generated for each tool
([SDD §6.1](docs/sdd/06-agent-instructions.md#61-one-source-many-tools)):

| Tool                     | Instructions                           | Skills or rules                                        |
| ------------------------ | -------------------------------------- | ------------------------------------------------------ |
| Claude Code              | `CLAUDE.md` containing `@AGENTS.md`    | `.claude/skills/<name>/SKILL.md`                       |
| Codex (OpenAI)           | `AGENTS.md`                            | `.agents/skills/<name>/`                               |
| Antigravity / Gemini CLI | `AGENTS.md` and `GEMINI.md`            | `.agents/skills/<name>/`                               |
| Cursor                   | `AGENTS.md`                            | `.cursor/rules/loomwork-<name>.mdc`                    |
| GitHub Copilot           | `.github/copilot-instructions.md`      | `.github/instructions/loomwork-<name>.instructions.md` |
| Windsurf                 | `AGENTS.md`                            | `.windsurf/rules/loomwork-<name>.md`                   |
| Aider                    | `AGENTS.md`, `CONVENTIONS.md`          | `read:` entries merged into `.aider.conf.yml`          |
| Zed                      | `.rules` (same content as `AGENTS.md`) | `.agents/skills/<name>/`                               |

`loomwork agents sync` writes these files and `loomwork agents check` fails
when they are missing, edited or stale. Generated files carry a header, and a
file you wrote yourself is never overwritten without `--force`
([`@loomwork/agents`](packages/agents/README.md)).

## Test-driven workflow

- Acceptance criteria are written as tests first, seen failing, and committed
  as a red commit that the CLI records and locks.
- Workers may not weaken, skip or delete those tests; `loomwork verify` checks.
- Little is run and little is printed: affected tests only while working.

Details in [SDD 09](docs/sdd/09-test-driven-workflow.md) and
[ADR-0008](docs/decisions/0008-test-contract.md).

## Packages

Dependencies point inwards: everything builds on `core`
([architecture](docs/sdd/02-architecture.md)).

```mermaid
flowchart BT
  config["@loomwork/config"]
  core["@loomwork/core"]
  github["@loomwork/github"]
  boardui["@loomwork/board-ui"]
  web["@loomwork/web"]
  orca["@loomwork/orca-plugin"]
  templates["@loomwork/templates"]
  agents["@loomwork/agents"]
  cli["loomwork (CLI)"]
  core --> config
  github --> core
  boardui --> core
  boardui --> github
  web --> boardui
  orca --> boardui
  templates --> core
  agents --> templates
  cli --> core
  cli --> github
  cli --> web
  cli --> templates
  cli --> agents
```

Each package has its own README:
[core](packages/core/README.md), [github](packages/github/README.md),
[board-ui](packages/board-ui/README.md), [web](packages/web/README.md),
[orca-plugin](packages/orca-plugin/README.md),
[templates](packages/templates/README.md), [agents](packages/agents/README.md)
and [cli](packages/cli/README.md).

## Contributing

Read the [constitution](docs/constitution.md), the [SDD](docs/sdd/README.md)
and [AGENTS.md](AGENTS.md) first; [lessons](docs/lessons.md) lists the
mistakes not to repeat.

- **Git flow:** `feature/*` from `develop`, merged by pull request. `release/*`
  and `hotfix/*` end in `main` with a `vX.Y.Z` tag. Never push to `main` or
  `develop`.
- **Conventional Commits** in English, scoped to the package:
  `feat(core): …`, `fix(web): …`, `docs: …`.
- **Changesets:** every user-facing change adds one with `pnpm changeset`.
- **Local checks**, from the root: `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- **Releasing:** the steps to publish a version on npm are in
  [docs/release.md](docs/release.md).

## License

[MIT](LICENSE)
