---
'@loomwork/core': patch
---

`create` and `propose` now refuse with `ID_COLLISION` instead of overwriting an existing ticket when `next-id` points at it; run `check` to inspect the counter.
