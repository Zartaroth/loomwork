# 1. Vision and scope

## 1.1 The problem

AI coding agents are good at executing well-defined work and weak at keeping
context across sessions, coordinating with each other and knowing when to stop
and ask. A team of agents without structure drifts:

- specs live in chat history and get lost;
- nobody can see what each agent is doing or resume its work;
- pull requests grow until they cannot be reviewed;
- every tool (Claude Code, Codex, Antigravity, Cursor…) needs its own
  instructions, which diverge.

## 1.2 What Loomwork is

A workflow plus the tools that make it stick:

1. **A backlog in the repository.** Epics and tickets as Markdown files on a
   dedicated branch, with one writer that enforces states and roles.
2. **An orchestrator–workers workflow.** A strong model designs, splits,
   dispatches and reviews. Cheaper or specialised models implement. A human
   Owner decides and merges.
3. **Persistent project memory.** A constitution, an SDD, ADRs and lessons that
   every agent reads, with clear rules about who may change what.
4. **Views and integrations.** A GitHub Projects mirror, an Orca panel and a
   local web board.
5. **Instructions for every major AI tool,** generated from one source.
6. **A guided installer** that sets all of it up in a new, templated or
   existing project.

## 1.3 Who uses it

| Persona | Uses Loomwork to |
|---|---|
| Solo developer with several AI agents | Run a "team" of agents without losing control |
| Tech lead | Give agents the same process a human team follows |
| Open-source maintainer | Let contributors' agents follow project rules |

## 1.4 In scope for v0.1

- Core library and CLI (`loomwork`), generalised from Fivold: no project
  hardcodes, epics, plans, the new states, Definition of Ready, WIP limits.
- GitHub Projects read-only mirror.
- Orca plugin and local web board sharing one UI.
- Skills and instructions for Claude Code, Antigravity/Gemini, Codex, Cursor
  and GitHub Copilot.
- Templates: constitution, SDD, ADR, AGENTS.md, lessons.
- Installer with three modes (new, from a base, adopt), importing GitHub issues
  and existing docs.
- Professional README (English and Spanish), MIT licence, changesets.

## 1.5 Out of scope for v0.1

- Deployable or multi-user web board (roadmap).
- Hosted service or accounts. Loomwork runs on the developer's machine.
- Other issue trackers (Jira, Linear) as sources of truth.
- Orchestrating agents on remote machines beyond what Orca already offers.
