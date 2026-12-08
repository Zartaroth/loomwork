---
'loomwork': minor
'@loomwork/core': minor
---

Ship the bundled `loomwork` CLI package (`packages/cli`, `dist/loomwork.mjs`) with zero runtime dependencies, grouped `--help`, `--version`, `brief <id>`, `as <role> [--tier <tier>] -- <command...>`, `config get|set` backed by `@loomwork/core`, `agents`/`orca` placeholders, and `scripts/lw.mjs` running the bundled binary while preserving `INIT_CWD`.
