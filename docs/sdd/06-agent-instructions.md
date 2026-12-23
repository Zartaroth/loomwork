# 6. Agent instructions and project docs

## 6.1 One source, many tools

Instructions are written once in `@loomwork/agents` and generated for each
tool. The project gets `AGENTS.md` as the common base, which most tools read,
plus what each tool needs on top:

| Tool                     | Generated                                                                      |
| ------------------------ | ------------------------------------------------------------------------------ |
| Claude Code              | `CLAUDE.md` importing `AGENTS.md`; skills in `.claude/skills/<name>/SKILL.md`  |
| Codex (OpenAI)           | `AGENTS.md`; skills in the Agent Skills open format                            |
| Antigravity / Gemini CLI | `AGENTS.md`, `GEMINI.md` when needed, and skills in the format they support    |
| Cursor                   | `.cursor/rules/loomwork-*.mdc`                                                 |
| GitHub Copilot           | `.github/copilot-instructions.md` and `.github/instructions/*.instructions.md` |

`loomwork agents sync` regenerates them, and `loomwork agents check` fails on
drift, as Fivold's `agents:check` does. Generated files carry a header that
says where their source is.

## 6.2 Skills

Skills follow the Agent Skills format (`SKILL.md` with a name and description
that drive when it loads, plus optional references). They are short and point
to the CLI rather than restating rules the core already enforces.

| Skill                   | Role                      | Covers                                                                                                                                                                                                                               |
| ----------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `loomwork-orchestrator` | Orchestrator              | The loop: read the docs, keep the SDD, split work into epics and tickets of size ≤ L, write specs that pass the Definition of Ready, choose the role, dispatch (Orca or manual), review plans and PRs, answer workers, write lessons |
| `loomwork-worker`       | All workers               | Start, plan, check tasks, log, ask, propose, report with evidence, never edit `.loomwork/` by hand. Per-tier sections for builder, solver and runner                                                                                 |
| `loomwork-owner-guide`  | Any (advice to the human) | What the Owner approves and merges, how to read the board, how to change the roster                                                                                                                                                  |
| `loomwork-init-docs`    | Orchestrator              | Interviewing the Owner and drafting constitution and SDD (new), or deriving them from code and docs (adopt)                                                                                                                          |
| `loomwork-adopt`        | Orchestrator              | Analysing an existing repository, importing issues and docs, creating the first epics                                                                                                                                                |

The skill tells each role what it may not touch, and the core refuses it anyway.

## 6.3 Project documents and who changes them

The installer creates them from `@loomwork/templates`, in the project language
([ADR-0004](../decisions/0004-hybrid-project-docs.md)). The package ships the
sources as Markdown under `templates/<lang>/`, compiles them into a generated
module checked by `templates:check`, and fills `{{projectName}}`,
`{{ticketPrefix}}`, `{{language}}`, `{{packageManager}}` and `{{date}}`; a
missing variable is an error. Its `AGENTS.md` carries an empty
`loomwork:agents` block that the agents generator fills:

| Document                       | Purpose                                                                                                 | Changed by                                          | Approved by           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------- |
| `docs/constitution.md`         | Non-negotiable principles                                                                               | Owner (the Orchestrator may draft)                  | Owner                 |
| `docs/sdd/`                    | What is built and why, by chapter; status and open questions in its index                               | Orchestrator                                        | Owner, through the PR |
| `docs/decisions/NNNN-*.md`     | ADRs: context, decision, alternatives, consequences. Accepted ones are never rewritten, only superseded | Orchestrator proposes                               | Owner                 |
| `docs/lessons.md`              | Retrospective rules learnt from failures                                                                | Orchestrator, after an epic, a phase or an incident | Owner, through the PR |
| `AGENTS.md`                    | How any agent works in this repo: commands, checks, boundaries                                          | Orchestrator                                        | Owner                 |
| Ticket spec, plan, log, report | One unit of work                                                                                        | Orchestrator (spec); worker (plan, log, report)     | Orchestrator reviews  |

Workers read all of them and change none, except what their ticket explicitly
allows. If something is missing or wrong, they propose a ticket.

## 6.4 Lessons (retrospective)

When an epic or a phase closes, or after an incident, the Orchestrator adds an
entry to `docs/lessons.md`:

- what happened;
- the rule adopted;
- where it is enforced (a skill, the core, a check).

Skills read the lessons file at the start of a session. Fivold's lessons seed
Loomwork's own file: for example, concurrent syncs duplicating issues, or a dev
plugin replacing the installed one.
