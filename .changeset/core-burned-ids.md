---
'@loomwork/core': patch
---

`create` and `propose` no longer burn a ticket id when they fail: the ticket is validated (schema, config, deps, parent, epic) with a provisional id before `next-id` is written, and a failed write or commit restores `next-id` and removes the ticket file.
