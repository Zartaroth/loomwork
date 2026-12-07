# Lessons

Rules learnt from real failures. The Orchestrator adds an entry after an epic,
a phase or an incident. Agents read this file at the start of a session.

| # | What happened | Rule | Enforced in |
|---|---|---|---|
| 1 | Fivold: several background syncs ran at once and could create duplicate GitHub issues | Network syncs take their own lock, coalesce requests and adopt existing `[ID]` issues | `@loomwork/github` |
| 2 | Fivold: a dev build of the Orca plugin with the installed id replaced the Owner's installation and left them without a panel | Never load a dev build under the installed plugin id: use a `-dev` copy | `@loomwork/orca-plugin` README, worker skill |
| 3 | Fivold: generated bundles were committed and silently went stale after the core changed | Every generated artifact has a check that rebuilds and compares | `bundle:check` in each package |
| 4 | Fivold: Orca refused to install a plugin folder containing pnpm's `node_modules` symlinks | Package plugins into a symlink-free folder and fail if any symlink remains | `loomwork orca package` |
| 5 | Fivold: an automation that woke an agent every 10 minutes would spend tokens on a deterministic command | Put deterministic work in the precheck; wake an agent only on warnings | Installer, Orca automation |
| 6 | Fivold: FIV-0005 was an XL ticket producing a 40k-line PR with no visible plan | Tickets are at most L; the plan is persisted and reviewed for L | Definition of Ready, `plan-review` |
| 7 | Fivold: a docs commit pushed after its PR merged never reached `develop` | Do not push to a branch whose PR is merged: open a new PR | Orchestrator skill |
| 8 | Fivold: pnpm marks `bin` targets executable, leaving a permanent mode change in git | Commit `bin` entry files with mode 100755 | Phase 0 |
| 9 | Bootstrap: the extracted core hardcodes Fivold's ticket prefix, areas and phases in its schema | Project-specific vocabulary lives in configuration, never in schemas | LW-0002, LW-0003 |
