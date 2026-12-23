---
'loomwork': patch
'@loomwork/agents': patch
---

`agents sync` and `agents check` accept a project's own `CLAUDE.md` or `GEMINI.md` that already has an `@AGENTS.md` line: it is kept as is (also with `--force`) instead of reported as a conflict.
