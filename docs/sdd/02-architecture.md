# 2. Architecture

## 2.1 Packages

A pnpm + Turborepo monorepo, written in TypeScript and published as one CLI.

| Package | Path | Role |
|---|---|---|
| `@loomwork/core` | `packages/core` | The single writer: schema, state machine, roles, storage, git, Definition of Ready, WIP, lessons hooks. Public API used by every other package |
| `@loomwork/github` | `packages/github` | GitHub Projects mirror (extracted from the core's `src/github`) |
| `@loomwork/board-ui` | `packages/board-ui` | The Kanban UI, framework-free, shared by the Orca plugin and the web board |
| `@loomwork/orca-plugin` | `packages/orca-plugin` | Orca panel and full-width editor, a host of `board-ui` |
| `@loomwork/web` | `packages/web` | `loomwork board`: a localhost server hosting `board-ui` |
| `@loomwork/agents` | `packages/agents` | Skill and instruction sources, plus the generator that writes them for each AI tool |
| `@loomwork/templates` | `packages/templates` | Constitution, SDD, ADR, AGENTS.md and lessons templates, in several languages |
| `loomwork` | `packages/cli` | The published binary: subcommands of every package and the `init` installer |
| `@loomwork/config` | `packages/config` | Shared ESLint, TypeScript, Vitest and Prettier settings |

Dependencies point inwards: everything depends on `core`; `core` depends on
nothing of Loomwork. `board-ui` knows nothing about Orca or HTTP: each host
injects a transport.

## 2.2 Data and flow

```mermaid
flowchart LR
  subgraph repo["Project repository"]
    direction TB
    LB[".loomwork/ worktree<br/>(branch loomwork)<br/>epics · tickets · config"]
    DOCS["docs/<br/>constitution · sdd · decisions · lessons"]
    AG["AGENTS.md + generated<br/>tool instructions & skills"]
  end
  CORE["@loomwork/core"]
  CLI["loomwork CLI"]
  ORCA["Orca plugin"]
  WEB["Web board"]
  GH["GitHub Projects"]
  CLI --> CORE
  ORCA --> CORE
  WEB --> CORE
  CORE -->|single writer| LB
  CORE -->|mirror| GH
  GH -.->|merged PRs only| CORE
  AG -.->|read by agents| CLI
  DOCS -.->|read by agents| AG
```

- **Backlog storage** stays as proven in Fivold: an orphan branch checked out
  as a worktree, here named `loomwork` and `.loomwork/`. One commit per
  operation, a background push, a write lock and a sync lock
  ([04](04-backlog-model.md)).
- **Project docs** live on the normal branches, because they change through
  reviewed pull requests like code.

## 2.3 Runtime modes

| Mode | When | Identity of the caller | Dispatching workers |
|---|---|---|---|
| **Orca** | Orca detected | Deduced from Orca's environment, as in Fivold | `orca orchestration worker-start`, one worktree per ticket |
| **Manual** | No Orca | `LOOMWORK_ROLE` and `LOOMWORK_ACTOR` env vars set by whoever launches the agent; `loomwork as <role>` helps | The Owner opens the agent and gives it `loomwork ticket brief <id>` |

Both modes share the core, the rules and the skills. Only identity and
dispatching differ. Without Orca, the Owner role is the default for a terminal
without those variables, as in Fivold.

## 2.4 Configuration

`.loomwork/loomwork.yaml` replaces Fivold's `backlog.yaml`:

- project name, ticket prefix and project language;
- phases;
- states (fixed set, configurable labels);
- **roster**: which tool and model plays each role;
- WIP limits;
- Definition of Ready rules;
- GitHub settings and the Orca settings.

A schema version and explicit migrations protect existing backlogs
(constitution X).
