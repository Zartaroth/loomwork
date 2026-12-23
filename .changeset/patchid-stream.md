---
'@loomwork/core': patch
'loomwork': patch
---

Fix `verify` failing with "maxBuffer length exceeded" after a rebase on large histories: the patch-id search now covers only `<base>..HEAD` and streams `git log -p` into `git patch-id`. `red` re-records a red commit that a rebase rewrote.
