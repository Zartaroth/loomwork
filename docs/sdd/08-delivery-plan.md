# 8. Delivery plan

Loomwork is built with Loomwork (dogfooding). Its own backlog lives on the
`loomwork` branch, starting with the Fivold CLI until the generalised one
replaces it. Fivold's phase 1 is paused until v0.1; then Fivold becomes the
first adopted project.

## 8.1 Phases to v0.1

| Phase                  | Content                                                                                                                                                                                    | Usable result                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| **0. Foundation**      | Monorepo (pnpm, Turborepo, `@loomwork/config`), packages renamed from `@fivold/*`, local checks, changesets, git flow hooks, AGENTS.md for this repo                                       | The extracted code builds and tests green under its new name |
| **1. Generic core**    | `loomwork.yaml` with schema and migrations, English state ids, epics, plan/log/report sections, planning states, Definition of Ready, WIP limits, manual-mode identity, the `loomwork` CLI | A project can run the full workflow with the CLI alone       |
| **2. Views and sync**  | `@loomwork/github` (epics as sub-issues), `@loomwork/board-ui`, Orca plugin on top of it, `@loomwork/web`                                                                                  | Board in Orca and in the browser; GitHub mirror              |
| **3. Agents and docs** | `@loomwork/templates`, `@loomwork/agents` with the five skills and the generator for the five tools, lessons                                                                               | Any of the five tools can play its role                      |
| **4. Installer**       | `loomwork init` with three modes, detection, roster, Orca and GitHub setup, imports; `upgrade`                                                                                             | `npx loomwork init` sets up a project end to end             |
| **5. Release v0.1**    | README (English + Spanish) with diagrams, an example project, release via changesets; Fivold migrates (ticket in Fivold)                                                                   | Tag `v0.1.0`; Fivold running on Loomwork                     |

## 8.2 Roadmap after v0.1

- Deployable read-only web board with authentication (Owner request,
  2026-12-06).
- Publish on npm and make the repository public: done on 2026-12-23 with
  `loomwork@0.2.2` ([release guide](../release.md)).
- More tools: Windsurf, Aider, Zed and others.
- EPIC-01, reliable views and easy change of AI: project isolation, layout tests
  in a real browser, interface language, one web for every project (ADR-0010),
  handover and substitutes (ADR-0011).
- Metrics: lead time, cycle time, review rounds and plan rejections ship as
  `loomwork metrics` ([04 §4.8](04-backlog-model.md#48-flow-metrics)); tokens
  per role wait until tools expose them.

## 8.3 How each ticket is done

As in [03](03-roles-and-workflow.md): spec → Definition of Ready → dispatch →
plan (reviewed if L) → PR with a changeset and evidence → Orchestrator review →
Owner merges.

## 8.4 Initial ticket plan

Loaded into the backlog once LW-0002 makes the prefix configurable. E*n* = epic
of phase _n_. Roles: B builder, S solver, R runner, O Orchestrator.

| Ticket  | Epic | Role | Size | Depends on             | Title                                                                                                                     |
| ------- | ---- | ---- | ---- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| LW-0001 | E0   | B    | L    | —                      | Monorepo foundation: workspace, config, renames, git flow, changesets                                                     |
| LW-0002 | E0   | S    | M    | 0001                   | Remove Fivold hardcodes: ticket prefix, areas, phases, project name                                                       |
| LW-0003 | E1   | B    | L    | 0002                   | `loomwork.yaml` schema v1, roster, migration from `backlog.yaml`, `.loomwork/` storage                                    |
| LW-0004 | E1   | B    | L    | 0003                   | English state ids, `planning`/`plan-review`, permission matrix, migration                                                 |
| LW-0005 | E1   | B    | L    | 0004                   | Ticket sections Spec/Plan/Log/Report; `plan`, `task`, `log`, `report`                                                     |
| LW-0006 | E1   | B    | M    | 0003                   | Epics: files, CLI, `ticket.epic`, progress                                                                                |
| LW-0007 | E1   | S    | M    | 0005                   | Definition of Ready and WIP limits                                                                                        |
| LW-0008 | E1   | B    | M    | 0003                   | Roles and tiers, roster, manual-mode identity                                                                             |
| LW-0009 | E1   | B    | L    | 0005, 0007, 0008, 0024 | `packages/cli`: the `loomwork` binary, English messages, i18n labels                                                      |
| LW-0010 | E2   | B    | L    | 0009                   | `@loomwork/github`: extract sync, epics as sub-issues                                                                     |
| LW-0011 | E2   | B    | L    | 0009                   | `@loomwork/board-ui`: shared Kanban UI with host transport                                                                |
| LW-0012 | E2   | B    | L    | 0011                   | Orca plugin on `board-ui`, renamed id, `loomwork orca package`                                                            |
| LW-0013 | E2   | B    | L    | 0011                   | `@loomwork/web`: local board server, SSE, URL token                                                                       |
| LW-0014 | E3   | S    | M    | 0009                   | `@loomwork/templates` in en and es                                                                                        |
| LW-0015 | E3   | O    | L    | 0009                   | Skill contents for every role                                                                                             |
| LW-0016 | E3   | B    | L    | 0015                   | `@loomwork/agents`: generator for five tools, `agents sync`/`check`                                                       |
| LW-0017 | E4   | B    | L    | 0014, 0016             | Installer flow, checks and detection                                                                                      |
| LW-0018 | E4   | B    | L    | 0017                   | Installer modes: new, from a base, adopt; imports                                                                         |
| LW-0019 | E4   | B    | M    | 0017, 0010, 0012       | Installer: Orca and GitHub setup, `loomwork upgrade`                                                                      |
| LW-0020 | E5   | O    | M    | 0018, 0019             | README en/es with diagrams and badges                                                                                     |
| LW-0021 | E5   | S    | M    | 0018, 0019             | Example project and end-to-end smoke test                                                                                 |
| LW-0022 | E5   | O    | S    | 0020, 0021             | Release v0.1.0 with changesets                                                                                            |
| LW-0023 | —    | B    | L    | —                      | Roadmap: deployable read-only web board with authentication                                                               |
| LW-0024 | E1   | B    | L    | 0005, 0007             | Test contract: AC ids, `ticket red`, locked tests and `unlock-test`, `test` and `verify` writing the Report, `tdd` policy |
| LW-0025 | E1   | S    | M    | 0024                   | Critical areas and separate-tester dispatch; periodic mutation testing (Stryker) opening proposals                        |
