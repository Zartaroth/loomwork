# 7. Installer

`npx loomwork init`, or `npx github:Zartaroth/loomwork init` while the repo is
private. Guided, visual, fast, and complete when it finishes (constitution
VIII). Built with `@clack/prompts`, and every step can be scripted with flags
for CI and for agents (`--yes`, `--mode`, `--tools`…).

## 7.1 Steps

```mermaid
flowchart TD
  A[Welcome + checks<br/>git repo · Node · gh] --> B{Mode}
  B -->|New| C1[Interview the Owner:<br/>name, language, goal]
  B -->|From a base| C2[Clone or copy a template repo<br/>and adopt its docs]
  B -->|Adopt| C3[Scan repo: stack, docs,<br/>issues · choose imports]
  C1 --> D
  C2 --> D
  C3 --> D
  D[AI tools: detect installed,<br/>choose any, installed or not] --> E{Orca?}
  E -->|Found| F1[Orca mode: install plugin,<br/>create sync automation]
  E -->|Missing| F2[Recommend Orca with link<br/>or continue in manual mode]
  F1 --> G
  F2 --> G
  G[Roster: tool + model per role,<br/>proposed from detection] --> H[GitHub Projects:<br/>scope check, project init]
  H --> I[Write: .loomwork branch + worktree,<br/>docs templates, AGENTS.md + tool files,<br/>skills, .gitignore]
  I --> J[Summary + next step:<br/>open your orchestrator and run its start skill]
```

## 7.2 Detection

| What              | How                                                                                                                                                                                                                        |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI tools          | Binaries on `PATH` (`claude`, `codex`, `agy`/`antigravity`, `gemini`, `cursor`) and config folders (`~/.claude`, `~/.codex`, `~/.gemini`, `.cursor/`)                                                                      |
| Orca              | `$ORCA_CLI_COMMAND`, `orca-ide`, or the Orca CLI shim, and then `orca status` (never the bare `orca` on Linux: it can be the screen reader)                                                                                |
| GitHub            | `gh auth status` and its scopes; offers `gh auth refresh -s project`                                                                                                                                                       |
| Existing Loomwork | An existing `.loomwork/` or a Fivold-style `.backlog/`: offers migration instead of init                                                                                                                                   |
| Package manager   | Lockfile (`pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `bun.lockb`, `uv.lock`…). In Orca mode, the installer writes `orca.yaml` with `scripts.setup` installing dependencies, so every worker worktree starts ready |

Tools that are not installed can still be selected: their instruction files
are generated, and the summary says how to install them.

## 7.3 Modes in detail

- **New.** A short interview (name, one-paragraph goal, language, ticket
  prefix, phases or "decide later"). The installer writes draft documents
  marked `status: draft`, and the first ticket asks the Orchestrator to complete
  the constitution and SDD with the Owner.
- **From a base.** A template repository URL or path. Its own `AGENTS.md`,
  ADRs and docs are kept and indexed; Loomwork's files are added around them.
- **Adopt.**
  - Reads the README, docs, ADRs and the package manifests.
  - Optionally imports open GitHub issues as `proposed` tickets.
  - Creates a ticket for the Orchestrator to draft the constitution and SDD
    from the code (`loomwork-adopt` skill).
  - Nothing is published or approved without the Owner.

## 7.4 Idempotency and updates

Running `init` again detects what exists and offers only the missing steps.
`loomwork upgrade` updates generated files and runs backlog migrations,
showing a diff before writing.
