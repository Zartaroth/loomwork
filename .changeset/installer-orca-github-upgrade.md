---
'loomwork': minor
---

The installer now sets up Orca and GitHub: in Orca mode it packages the plugin into `.loomwork-cache/` and installs it (it never approves capabilities: it prints the exact `--approve` command for the Owner) and creates the `Loomwork · sync` automation (`--no-automation` skips it); with the `project` scope it runs `sync --init` and reports the Project URL (`--no-github` skips it). Add `loomwork upgrade [--yes] [--dry-run] [--json]` to run pending migrations, regenerate the agent files with a diff and reinstall the plugin when its version changed.
