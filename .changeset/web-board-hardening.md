---
'loomwork': minor
'@loomwork/web': minor
---

Harden the web boards: the local board (`board --web`) now sends the same Content-Security-Policy and security headers as `board --serve`, and `POST /login` in serve mode is rate limited per client address (10 failed attempts per 10 minutes, then `429` with `Retry-After`). The new `--trust-proxy` flag counts logins by `X-Forwarded-For` behind a reverse proxy. `pnpm --filter @loomwork/web run docker:check` builds the Docker image and runs its help.
