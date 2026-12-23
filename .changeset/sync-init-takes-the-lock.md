---
'@loomwork/core': patch
'@loomwork/github': patch
'loomwork': patch
---

`loomwork sync --init` now takes `.sync.lock` like `sync` does, so a background sync can no longer run in the middle of an init. Init waits for a running sync (up to 60 s), exits non-zero with a "sync is running" message on timeout, and runs one sync pass for requests coalesced meanwhile. `--dry-run` takes no lock.
