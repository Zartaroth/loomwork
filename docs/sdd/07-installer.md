# 7. Installer

`npx loomwork init` once Loomwork is on npm; until then, the CLI built from
source ([ADR-0007](../decisions/0007-node-cli-distribution-mit.md)). Guided,
visual, fast, and complete when it finishes (constitution VIII). Built with
`@clack/prompts`, and every step can be scripted with flags
for CI and for agents (`--yes`, `--mode`, `--tools`…).

## 7.0 Invocation

| Command                                         | What it does                                                                                                                                                   |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `loomwork init` in a terminal                   | The guided installer                                                                                                                                           |
| `loomwork init --yes [flags]`                   | The same flow without prompts: flags (`--name`, `--prefix`, `--language`, `--tools`, `--mode`, `--goal`, `--phases`, `--base`, `--import-issues`) and defaults |
| `loomwork init --backlog-only`                  | Only the backlog: the `loomwork` branch, the `.loomwork/` worktree and `loomwork.yaml`                                                                         |
| `loomwork init` without a terminal              | Same as `--backlog-only`, plus one line saying that `--yes` runs the full install                                                                              |
| `loomwork init --no-automation`                 | Install without creating the Orca sync automation                                                                                                              |
| `loomwork init --no-github`                     | Install without touching GitHub Projects                                                                                                                       |
| `loomwork upgrade [--yes] [--dry-run] [--json]` | Bring an installed project up to the current Loomwork ([§7.4](#74-idempotency-and-updates))                                                                    |

Scripts and tests that called the old `init` keep working. The installer never
commits anything outside `.loomwork/`: the summary tells the Owner to review
and commit.

**What the installer covers today.** The frame: checks, detection, the step
flow, the three modes (**New**, **From a base** and **Adopt**) with the optional
import of open GitHub issues, AI tools, the Orca plugin and sync automation, the
roster proposal, the GitHub scope check and Project creation, the write step and
the summary. The prompts are `@clack/prompts`, bundled into `dist/loomwork.mjs`,
so the published CLI has no runtime dependencies.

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

**Orca and GitHub steps (details).** The `orca`, `orca-sync` and `github` steps
only detect and decide, and record the plan in the state. Nothing outside the
repository changes (plugin install, automation, `gh auth refresh`,
`sync --init`) until the write step has succeeded: the post-write
`external-setup` step carries the plan out. If the write fails, the flow stops
and says that nothing external was changed.

- **Plugin** (`orca` step, Orca mode, Orca running). The installer packages the
  plugin like `loomwork orca package` into
  `<repo>/.loomwork-cache/orca-plugin/loomwork/` (git-ignored, no symlinks) and
  runs `plugin install <dir> --json` through the detected Orca command. If a
  plugin with id `loomwork` is already installed, it reports it and skips. It
  never uses the `-dev` id. When Orca answers `approval_required` (exit 3), the
  installer does **not** approve: approving capabilities is the Owner's
  decision. It lists the access Orca asks for, prints the exact `--approve`
  command and goes on.
- **Automation** (`orca-sync` step, after the roster). If no automation named
  `Loomwork · sync` exists for this repository, it creates one (default yes
  interactively, `--yes` creates it, `--no-automation` skips it):
  every 10 minutes; a **precheck** that runs `loomwork sync --json`
  (`node_modules/.bin/loomwork` first, then `PATH`) and exits 1, skipping the
  agent, when the result is ok with no warnings; a prompt in the project
  language that asks the agent to run `loomwork sync --dry-run` and summarize
  the warnings in 3–5 lines without changing anything; and the roster's
  `runner` tool, model and effort, or else the cheapest selected tool Orca can launch
  (`claude`, `codex`, `antigravity`).
- **GitHub** (`github` step decides, `external-setup` runs it). Without the
  `project` scope the installer offers `gh auth refresh -s project`
  interactively; with `--yes` it prints the command instead, because it opens a
  browser. With auth and scope it runs `sync --init` (Project, fields, labels,
  milestones, epic issues; default yes, `--yes` runs it, `--no-github` skips
  it) once the backlog exists, and the summary shows the Project URL. Failures
  are reported and never abort the install.

## 7.2 Detection

| What              | How                                                                                                                                                                                                                                                        |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI tools          | Binaries on `PATH` (`claude`, `codex`, `agy`/`antigravity`, `gemini`, `cursor`, `windsurf`, `aider`, `zed`) and config folders (`~/.claude`, `~/.codex`, `~/.gemini`, `.cursor/`, `~/.codeium/windsurf`, `.windsurf/`, `.aider.conf.yml`, `~/.config/zed`) |
| Orca              | `$ORCA_CLI_COMMAND`, `orca-ide`, or the Orca CLI shim, and then `orca status` (never the bare `orca` on Linux: it can be the screen reader)                                                                                                                |
| GitHub            | `gh auth status` and its scopes; offers `gh auth refresh -s project`                                                                                                                                                                                       |
| Existing Loomwork | An existing `.loomwork/` or a Fivold-style `.backlog/`: offers migration instead of init                                                                                                                                                                   |
| Package manager   | Lockfile (`pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `bun.lockb`, `uv.lock`…). In Orca mode, the installer writes `orca.yaml` with `scripts.setup` installing dependencies, so every worker worktree starts ready                                 |

Detection is a set of pure functions over an injected environment (PATH
lookup, file existence, command runner), so tests never touch the real machine.
The Orca CLI is never run as a bare `orca`. The roster proposal comes from one
defaults table (`packages/cli/src/installer/roster/defaults.ts`); a tool
without a default model uses the tool's own default.

Tools that are not installed can still be selected: their instruction files
are generated, and the summary says how to install them.

## 7.3 Modes in detail

`--mode new|base|adopt` scripts the choice. With `--yes` and no `--mode`, the
installer picks **Adopt** when `HEAD` has files besides `.gitignore`, **From a
base** when `--base` is given, and **New** otherwise. In every mode the first
ticket is created only when the backlog is new, so running `init` again never
adds a second one. If the tickets cannot be created, the files stay written and
the summary says why.

- **New** (`--goal "…" --phases "Build,Ship"`).
  - The interview asks for the name, a one-paragraph goal, the language, the
    ticket prefix and the phases (a comma-separated list, or empty to decide
    later). The phases go to the backlog init, with ids from 1.
  - The goal fills `docs/sdd/01-vision-and-scope.md` through the optional
    template variable `goal`. When it is empty the template renders a short
    "to be written with the Owner" line in the project language.
  - Every document written under `docs/` starts with `status: draft`
    frontmatter. `AGENTS.md` is the generated entry point and is not a draft.
  - First ticket: role `orchestrator`, type `docs`, size M, "Complete the
    constitution and SDD with the Owner". Its spec points to the
    `loomwork-init-docs` skill and lists the draft files.
- **From a base** (`--base <git-url|path>`).
  - A path is copied. A URL is cloned with `git clone --depth 1` into a
    temporary folder outside the repository (through the injected command
    runner), copied and removed.
  - `.git` is excluded and links are not followed. A file the target already
    has is never overwritten: it is listed as skipped.
  - The base's own `AGENTS.md`, ADRs and docs are kept. Loomwork's templates
    are written only where a file is missing (not marked as drafts), and the
    agents block is appended to the base's `AGENTS.md`.
  - First ticket: role `orchestrator`, type `docs`, size M, to reconcile the
    base docs with Loomwork's structure (`loomwork-init-docs`), listing the
    documents the base brought.
- **Adopt.**
  - Scan: README, contributing guide, `docs/`, the ADR folders (`docs/adr`,
    `docs/decisions`, `adr/`) and the package manifests (`package.json`,
    `pyproject.toml`, `go.mod`, `Cargo.toml`…). The survey names the stack,
    the docs and ADRs found, and the `test`, `lint`, `typecheck` and `build`
    scripts of `package.json`.
  - Templates are written only where a file is missing. Existing docs are
    never touched.
  - First ticket: role `orchestrator`, type `docs`, size L, "Adopt: draft the
    constitution and SDD from the code". Its spec embeds the survey and points
    to the `loomwork-adopt` and `loomwork-init-docs` skills.
  - Nothing is published or approved without the Owner.
- **Issue import** (Adopt and From a base; `--import-issues`, or a prompt that
  defaults to no).
  - Open issues are read with
    `gh issue list --state open --json number,title,body,labels,url` through
    the injected runner (the only way the installer talks to GitHub). Pull
    requests are skipped.
  - Each issue becomes a `proposed` ticket under the first ticket: the
    original title, a spec with the link and the body under "Imported from
    GitHub", and `importedFrom: { issue, url }`. Bugs (by label) are typed
    `bug`, the rest `feature`.
  - Importing does not change the issue. **When the Owner approves an import,
    it is linked to its GitHub issue, and from then on the sync prefixes the
    issue's title with `[ID]` and manages its labels.** A rejected import
    leaves `github` empty, so the original issue is never touched (§4.2). The
    prompt and the summary say this plainly.

## 7.4 Idempotency and updates

Running `init` again detects what exists and offers only the missing steps.

`loomwork upgrade [--yes] [--dry-run] [--delete-legacy-remote] [--json]` brings an installed project up
to the current Loomwork:

1. runs the pending backlog migrations (`migrate`);
2. regenerates the agent files for the configured tools (`agents sync`);
3. in Orca mode, repackages the plugin and reinstalls it when its version
   changed (the same approval rule as the installer: it never approves).

Before writing it prints the plan: the migrations to run, then the agent files
created, updated or removed, as a unified diff for updated files. It asks for
confirmation unless `--yes` (without a terminal and without `--yes` it prints
the plan and exits 1). `--dry-run` prints the plan and writes nothing. It is
idempotent: a second run prints "Nothing to do". Files that exist without the
generated header are listed and left alone.

Applying (anything but `--dry-run`) is Owner/Orchestrator only: a worker gets
`PERMISSION_DENIED` before anything is read or written. Before the first change
it checks that git has an identity, that the backlog worktree is clean and that
no backlog lock is held; a failed check changes nothing and names the fix.
Migration 0001 is atomic (a failure restores the `backlog` branch, the
`.backlog/` worktree and the index) and keeps `origin/backlog` as an archive;
`--delete-legacy-remote` deletes it after a successful push.
