# Loomwork — Software Design Document

> **Status:** 0.1 draft (2026-12-06), pending Owner approval.
> **Audience:** whoever builds or reviews Loomwork, human or AI.
> **Origin:** extracted with history from `fivold-platform` (`tools/backlog`,
> `tools/orca-backlog`), where the workflow was designed and proven
> ([ADR-0001](../decisions/0001-extract-from-fivold-with-history.md)).

Loomwork weaves the work of several AI agents into one project. Its pieces are a
**file-based backlog**, an **orchestrator–workers workflow** with enforced
roles, the **persistent documentation** the agents read, and the **tools**
around them: a CLI, a GitHub Projects mirror, an Orca panel, a web board, a
guided installer, and skills for the main AI coding tools.

Read [the constitution](../constitution.md) first.

## Index

| #   | Chapter                                                         | Answers                                                                   |
| --- | --------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | [Vision and scope](01-vision-and-scope.md)                      | What problem it solves, for whom, what is in and out                      |
| 2   | [Architecture](02-architecture.md)                              | Packages, data flow, runtime modes                                        |
| 3   | [Roles and workflow](03-roles-and-workflow.md)                  | Owner, Orchestrator, Workers; the life of a ticket                        |
| 4   | [Backlog model](04-backlog-model.md)                            | Epics, tickets, plans, states, permissions, Definition of Ready, WIP      |
| 5   | [Integrations](05-integrations.md)                              | GitHub Projects, Orca, web board                                          |
| 6   | [Agent instructions and project docs](06-agent-instructions.md) | Skills, AGENTS.md generation, constitution/SDD/ADR templates, lessons     |
| 7   | [Installer](07-installer.md)                                    | `npx loomwork init`: modes, detection, roster                             |
| 8   | [Delivery plan](08-delivery-plan.md)                            | Phases to v0.1 and the roadmap after it                                   |
| 9   | [Test-driven workflow](09-test-driven-workflow.md)              | Test contract, red commit, locked tests, separate tester, spending little |

## Decisions this SDD fixes

Each one has an ADR in [decisions/](../decisions/README.md).

| #   | Decision                                                                                                                                       | ADR  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| D1  | Extract the backlog from Fivold keeping history; Fivold later adopts Loomwork                                                                  | 0001 |
| D2  | Role names follow the _orchestrator–workers_ pattern: Owner, Orchestrator, Worker (builder, solver, runner)                                    | 0002 |
| D3  | Epic → Ticket → Plan: one ticket is one reviewable PR, and the worker persists its plan inside the ticket                                      | 0003 |
| D4  | Hybrid project documentation: constitution + SDD chapters + ADRs + ticket specs + lessons                                                      | 0004 |
| D5  | Tool-agnostic and Orca-first, with a manual mode                                                                                               | 0005 |
| D6  | Changesets with git flow for versions and releases                                                                                             | 0006 |
| D7  | Distributed as a Node CLI (`npx loomwork init`); MIT licence                                                                                   | 0007 |
| D8  | Test contract: acceptance criteria with ids, red commit, locked tests, policy by type and size, separate tester for critical areas, cheap runs | 0008 |
| D9  | Deployable read-only board: `board --serve`, a clone of the `loomwork` branch, named viewer tokens, Docker                                     | 0009 |
| D10 | One local web for every registered project; every request carries its project and none writes to another                                        | 0010 |
| D11 | Changing the AI: roster for workers, single-use code and relay for the orchestrator, substitutes the Owner confirms                            | 0011 |

## Open questions

| #   | Question                                           | Status                    |
| --- | -------------------------------------------------- | ------------------------- |
| 1   | Deployable read-only web board with authentication | Done in v0.2.0 (ADR-0009) |
| 2   | Publishing on npm and making the repo public       | Done 2026-12-23, v0.2.2   |
| 3   | Support for more AI tools (Windsurf, Aider, Zed…)  | Done in v0.2.0 (06 §6.1)  |

## Conventions

- English for Loomwork's code, docs and skills. Generated project documents use
  the project language.
- "Owner" is the human in charge of a project; "Orchestrator" and "Worker" are
  AI roles ([03](03-roles-and-workflow.md)).
