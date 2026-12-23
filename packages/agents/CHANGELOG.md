# @loomwork/agents

## 0.2.2

### Patch Changes

- @loomwork/templates@0.2.2

## 0.2.1

### Patch Changes

- 70903a4: `agents sync` and `agents check` accept a project's own `CLAUDE.md` or `GEMINI.md` that already has an `@AGENTS.md` line: it is kept as is (also with `--force`) instead of reported as a conflict.
  - @loomwork/templates@0.2.1

## 0.2.0

### Patch Changes

- @loomwork/templates@0.2.0

## 0.1.0

### Minor Changes

- fab97b7: Add `loomwork agents sync` and `loomwork agents check`: generate the skills and instructions of Claude Code, Codex, Antigravity/Gemini CLI, Cursor and GitHub Copilot from one source, fill the `loomwork:agents` block of `AGENTS.md`, and fail on drift. Add the optional `agents.tools` setting to `loomwork.yaml`.
- 98dea8e: Add the `@loomwork/agents` package with the content of the five Loomwork skills (orchestrator, worker, owner guide, init-docs and adopt) in the Agent Skills format, and a contract test that checks their frontmatter, size, links, project-neutral wording, lesson coverage and `loomwork` commands.

### Patch Changes

- Updated dependencies [00431c3]
  - @loomwork/templates@0.1.0
