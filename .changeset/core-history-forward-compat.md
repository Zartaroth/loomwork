---
'@loomwork/core': patch
'@loomwork/orca-plugin': patch
---

History accepts actions written by a newer Loomwork: an unknown action matching `^[a-z][a-z-]*$` is kept byte-for-byte (extra fields included) when a command writes the ticket back, and `check` reports it as an `UNKNOWN_HISTORY_ACTION` warning instead of refusing the ticket (LW-0030).
