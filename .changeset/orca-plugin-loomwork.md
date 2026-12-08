---
'@loomwork/orca-plugin': minor
'loomwork': minor
'@loomwork/board-ui': minor
'@loomwork/core': minor
---

Rename the Orca plugin to Loomwork (`loomwork` / `loomwork-dev`), bundle its standalone worker, and ship `loomwork orca package`:

- Update plugin identity (`id: "loomwork"`, `name: "Loomwork"`, `.loomwork/board.loomwork`, `loomworkPath`, English titles/descriptions, and `LOOMWORK_DISABLE_SYNC` resolving `<repo>/node_modules/.bin/loomwork` then `PATH`).
- Bundle `src/worker.ts` into standalone `worker/worker.mjs` (covered by `bundle:check`) and update `board-ui` / `core` `.gitignore` references to `.loomwork` and `board.loomwork`.
- Implement `loomwork orca package [--dev] [--out <dir>]` in `loomwork` CLI carrying the built plugin runtime assets inside the published package, transforming `--dev` manifests to `loomwork-dev` / `Loomwork (dev)`, verifying zero symlinks, and printing capabilities for approval.
