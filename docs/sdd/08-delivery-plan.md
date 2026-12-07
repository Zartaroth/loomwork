# 8. Delivery plan

Loomwork is built with Loomwork (dogfooding). Its own backlog lives on the
`loomwork` branch, starting with the Fivold CLI until the generalised one
replaces it. Fivold's phase 1 is paused until v0.1; then Fivold becomes the
first adopted project.

## 8.1 Phases to v0.1

| Phase | Content | Usable result |
|---|---|---|
| **0. Foundation** | Monorepo (pnpm, Turborepo, `@loomwork/config`), packages renamed from `@fivold/*`, local checks, changesets, git flow hooks, AGENTS.md for this repo | The extracted code builds and tests green under its new name |
| **1. Generic core** | `loomwork.yaml` with schema and migrations, English state ids, epics, plan/log/report sections, planning states, Definition of Ready, WIP limits, manual-mode identity, the `loomwork` CLI | A project can run the full workflow with the CLI alone |
| **2. Views and sync** | `@loomwork/github` (epics as sub-issues), `@loomwork/board-ui`, Orca plugin on top of it, `@loomwork/web` | Board in Orca and in the browser; GitHub mirror |
| **3. Agents and docs** | `@loomwork/templates`, `@loomwork/agents` with the five skills and the generator for the five tools, lessons | Any of the five tools can play its role |
| **4. Installer** | `loomwork init` with three modes, detection, roster, Orca and GitHub setup, imports; `upgrade` | `npx loomwork init` sets up a project end to end |
| **5. Release v0.1** | README (English + Spanish) with diagrams, an example project, release via changesets; Fivold migrates (ticket in Fivold) | Tag `v0.1.0`; Fivold running on Loomwork |

## 8.2 Roadmap after v0.1

- Deployable read-only web board with authentication (Owner request,
  2026-12-06).
- Publish on npm and make the repository public.
- More tools: Windsurf, Aider, Zed and others.
- Metrics: lead time per ticket, review rounds, tokens per role when tools
  expose them.

## 8.3 How each ticket is done

As in [03](03-roles-and-workflow.md): spec → Definition of Ready → dispatch →
plan (reviewed if L) → PR with a changeset and evidence → Orchestrator review →
Owner merges.
