---
'loomwork': patch
'@loomwork/core': patch
---

`loomwork init` now writes the chosen tools to `agents.tools` in `loomwork.yaml`, so `agents check` and `upgrade` no longer treat the Cursor files that init created as stale.
