# 6. Agent instructions and project docs

## 6.1 One source, many tools

Instructions are written once in `@loomwork/agents` and generated for each
tool. The project gets `AGENTS.md` as the common base, which most tools read,
plus what each tool needs on top:

| Tool                     | Instructions                                                                                      | Skills or rules                                                                                              | Docs                                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code              | `CLAUDE.md` containing `@AGENTS.md`                                                               | `.claude/skills/<name>/SKILL.md` and `references/`                                                           | [Skills](https://code.claude.com/docs/en/skills)                                                                                                              |
| Codex (OpenAI)           | `AGENTS.md`                                                                                       | `.agents/skills/<name>/` (Agent Skills format)                                                               | [Skills](https://developers.openai.com/codex/skills)                                                                                                          |
| Antigravity / Gemini CLI | `AGENTS.md`; `GEMINI.md` containing `@AGENTS.md` (Gemini CLI default)                             | `.agents/skills/<name>/`, the same folder as Codex                                                           | [Antigravity skills](https://antigravity.google/docs/skills), [GEMINI.md](https://geminicli.com/docs/cli/gemini-md/)                                          |
| Cursor                   | `AGENTS.md` (read natively)                                                                       | `.cursor/rules/loomwork-<name>.mdc`, one per skill: `description`, `alwaysApply: false`, references inlined  | [Rules](https://cursor.com/docs/context/rules)                                                                                                                |
| GitHub Copilot           | `.github/copilot-instructions.md` (points to `AGENTS.md`, lists skills)                           | `.github/instructions/loomwork-<name>.instructions.md`: `description` only, no `applyTo`, references inlined | [Repository instructions](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/add-custom-instructions/add-repository-instructions) |
| Windsurf                 | `AGENTS.md` (read natively)                                                                       | `.windsurf/rules/loomwork-<name>.md`: `trigger: model_decision` and `description`, references inlined        | [Memories and rules](https://docs.windsurf.com/windsurf/cascade/memories) (moved to [docs.devin.ai](https://docs.devin.ai/desktop/cascade/memories))          |
| Aider                    | `AGENTS.md` and `CONVENTIONS.md` (generated: workflow, skill list, worker skill)                  | `read:` in `.aider.conf.yml` lists both files; the file is merged, never replaced                            | [Conventions](https://aider.chat/docs/usage/conventions.html), [YAML config](https://aider.chat/docs/config/aider_conf.html)                                  |
| Zed                      | `.rules`, a copy of `AGENTS.md` (Zed uses the first match, and `.rules` comes before `AGENTS.md`) | `.agents/skills/<name>/`, the same folder as Codex                                                           | [Instructions](https://zed.dev/docs/ai/instructions), [Skills](https://zed.dev/docs/ai/skills)                                                                |

Skill names already start with `loomwork-`, so the Cursor and Copilot files keep a single prefix. A path shared by
several tools (`AGENTS.md`, `.agents/skills/`) is written once.

`loomwork agents sync [--tools a,b] [--dry-run] [--force] [--json]` writes the files
and `loomwork agents check [--tools a,b] [--json]` fails on drift, as Fivold's
`agents:check` does. Every generated file carries a header
(`loomwork:generated`) that names its source and says to run `loomwork agents sync`
instead of editing it; the header goes after the YAML frontmatter where the file has
one, and inside the block in `AGENTS.md`.

- **`AGENTS.md`.** The generator fills only the `loomwork:agents` block (workflow
  summary and skills table). Text outside the markers is never changed; without
  markers the block is appended; without a file, the `@loomwork/templates`
  `AGENTS.md` is used.
- **Who merges.** `workflow.merge` (`owner` by default, or `orchestrator`) is stated in the
  `AGENTS.md` block, and each skill keeps only the variant of its rule: a variant is written
  in the skill source between `<!-- merge:owner -->` / `<!-- merge:orchestrator -->` marker
  lines and a closing `<!-- /merge -->` line, and no marker reaches a generated file. `sync`,
  `check` and `upgrade` all read the rule from `loomwork.yaml`.
- **Which tools.** The union of the distinct `roster.<role>.tool` values (`claude`, `codex`,
  `antigravity` or `gemini`, `cursor`, `copilot`, `windsurf`, `aider`, `zed`; `manual` has no target)
  and the optional `agents.tools` list in `loomwork.yaml`, which adds extra tools beyond the roster.
  `--tools` replaces both for one run. A role's tool therefore never goes without instructions.
  Unknown tools are reported and skipped.
- **Changing a role's tool.** `loomwork roster set <role> <tool>` does it in one step and runs the
  sync (see [3.5](03-roles-and-workflow.md#35-changing-the-ai-of-a-role)). `loomwork config set` on `roster`, `roster.<role>` or
  `roster.<role>.tool` refuses a tool that is not in that list (or `manual`) and names the
  known ones; nothing is committed. A file that already holds an unknown tool still loads, and
  `agents check` warns about it. After a roster change that needs new files, `config set` says to
  run `loomwork agents sync`; it never writes outside `.loomwork/` itself. `agents check` fails
  when a roster tool has no generated files and names the role, the tool and that command
  (`rosterGaps` in `--json`); it skips this check when `--tools` is given.
- **Stale and conflicting files.** `sync` deletes generated files no selected tool
  produces any more, only if they carry the header. A target that exists without the
  header is the project's own: `sync` reports a conflict and leaves it, `check`
  fails on it, and `sync --force` overwrites it.
- **A project file that already imports `AGENTS.md`.** A `CLAUDE.md` or `GEMINI.md`
  without the header that has a line which, trimmed, is exactly `@AGENTS.md` is the
  project's own and already does what the generated file would. `sync` leaves it
  untouched, also with `--force`, and reports it as `kept (project file imports
AGENTS.md)`; `check` does not fail on it. Without that line it is a conflict as above.
- **`.aider.conf.yml`.** The project's own file: `sync` adds `AGENTS.md` and
  `CONVENTIONS.md` to its `read:` list once (a string value becomes a list), keeps every
  other key and comment, and never deletes it. A file that is not valid YAML, or whose
  `read:` is not a string or a list, is reported as a conflict and `--force` does not
  replace it: add the two entries by hand.
- **Zed `.rules`.** Regenerated from `AGENTS.md` on every sync, so editing `AGENTS.md`
  makes `check` report `.rules` as drifted until `sync` runs.
- **Embedded skills.** The skills are compiled into a generated module checked by
  `bundle:check`, so the bundled CLI reads no files from the package.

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
