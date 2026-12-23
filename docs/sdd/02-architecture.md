# 2. Architecture

## 2.1 Packages

A pnpm + Turborepo monorepo, written in TypeScript and published as one CLI.

| Package                 | Path                   | Role                                                                                                                                                              |
| ----------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@loomwork/core`        | `packages/core`        | The single writer: schema, state machine, roles, storage, git, Definition of Ready, WIP, lessons hooks. Public API used by every other package                    |
| `@loomwork/github`      | `packages/github`      | GitHub Projects v2 mirror, epics as parent/sub-issues, and merged PR sync                                                                                         |
| `@loomwork/board-ui`    | `packages/board-ui`    | The Kanban UI, framework-free, shared by the Orca plugin and the web board                                                                                        |
| `@loomwork/orca-plugin` | `packages/orca-plugin` | Orca panel and full-width editor, a host of `board-ui`                                                                                                            |
| `@loomwork/web`         | `packages/web`         | `loomwork board`: a localhost server hosting `board-ui`                                                                                                           |
| `@loomwork/agents`      | `packages/agents`      | Skill and instruction sources, plus the generator that writes them for each AI tool                                                                               |
| `@loomwork/templates`   | `packages/templates`   | Constitution, SDD, ADR, lessons and AGENTS.md templates in English and Spanish, compiled into a generated module and rendered with `renderTemplate` / `renderAll` |
| `loomwork`              | `packages/cli`         | The published binary: subcommands of every package and the `init` installer                                                                                       |
| `@loomwork/config`      | `packages/config`      | Shared ESLint, TypeScript, Vitest and Prettier settings                                                                                                           |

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

| Mode       | When          | Identity of the caller                                                                                                                             | Dispatching workers                                          |
| ---------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| **Orca**   | Orca detected | Deduced fail-closed via the 5-step order below                                                                                                     | `orca orchestration worker-start`, one worktree per ticket   |
| **Manual** | No Orca       | `LOOMWORK_ROLE` (`owner` \| `orchestrator` \| `worker`) and `LOOMWORK_TIER` env vars set by whoever launches the agent; `loomwork as <role>` helps | The Owner opens the agent and gives it `loomwork brief <id>` |

Identity resolution runs in strict precedence order:

1. **Caller's worktree (`worktree`).** If the caller's git top level (from `INIT_CWD`) is a linked worktree other than the main checkout, the caller is always a **worker** (fail closed). It owns the ticket whose `assignee.worktree` matches that path; inside an unassigned linked worktree it owns nothing and can only read.
2. **Orca worker match (`orca-worker`).** `ORCA_TERMINAL_HANDLE` or `ORCA_AGENT_SESSION_ID` matching a live worker or an assigned ticket resolves to **worker**.
3. **Explicit variables (`env`).** `LOOMWORK_ROLE` (and `LOOMWORK_TIER` for workers) for manual mode. They can never raise a caller already identified as a worker by rules 1–2.
4. **Orca agent session (`orca-session`).** `ORCA_AGENT_SESSION_ID` matching no worker resolves to **orchestrator**.
5. **Main checkout (`main-checkout`).** In the main checkout with no Orca or Loomwork variables, the caller resolves to **owner**.

Both modes share the core, the rules and the skills. Only identity and
dispatching differ. `whoami` prints the resolved role, tier, owned ticket and
deciding rule.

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

## 2.5 Source layout

Each package organizes its `src/` tree by **feature folder** rather than flat
lists of files. Folders stay small (at most 12 source files outside `__tests__/`)
and every source or test file stays well under ESLint's 450-line cap (target
<= 400 lines, split by responsibility rather than compressed).

Each feature folder exposes its API through an `index.ts` barrel; cross-feature
imports go through the sibling feature's `index.ts` rather than deep internal
files (avoiding cycles between domain folders).

- **`packages/core/src/`**:
  - `domain/`: `shared/`, `ticket/`, `epics/`, `config/`, `workflow/`, `tdd/`,
    `legacy/`
  - `infra/`: `actor/`, `git/`, `storage/`, `exec/`
  - `core/`: `shared/`, `service/`, `tickets/`, `sections/`, `epics/`, `tdd/`,
    `check/`, `init/`, `mutation/`
  - `migrations/` (`0001`–`0005`)
  - `test-support/` for shared test helpers and fixtures
- **`packages/github/src/`**: `port/`, `adapter/`, `mapping/`, `epics/`, `pr/`,
  `init/`, `sync/`, and `test-support/` (`FakeGitHubPort`)
- **`packages/cli/src/`**: thin entrypoint (`main.ts`, `help.ts`) plus `lib/`,
  `format/`, and `commands/` (barrel `index.ts` + `register.ts` + feature command modules)
- **`packages/board-ui/src/`**: `protocol/`, `domain/`, `state/`, `i18n/`, `views/`,
  `events/`, `mount/`, and `styles/` (`themes/light.css`, `themes/dark.css`)
- **`packages/orca-plugin/src/`**: `domain/` (worker agent status), `host/`
  (Orca `BoardHost` + `--orca-*` → `--lw-*` theme mapping), `types/`, `worker/`,
  and thin `panel/` and `editor/` entrypoints

Moved unit and integration tests live alongside their feature in
`<feature>/__tests__/`, keeping `packages/core/src/__tests__/public-api.integration.test.ts`
and `packages/github/src/__tests__/public-api.integration.test.ts` as the public export
contract guards.
