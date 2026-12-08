---
'@loomwork/core': patch
'loomwork': patch
'@loomwork/orca-plugin': patch
---

Reorganize `packages/core`, `packages/cli`, and `packages/orca-plugin` sources and tests into feature folders with `index.ts` barrels, split files larger than 400 lines by responsibility, preserve `@loomwork/core`'s exact public API exports, rebuild plugin and CLI bundles, and fix the remaining Spanish assign status label in the CLI.
