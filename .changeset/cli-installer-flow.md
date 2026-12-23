---
'loomwork': minor
---

`loomwork init` is now the guided installer: it checks git, Node and `gh`, detects AI tools, Orca, GitHub and the package manager, interviews the Owner for a new project, proposes a roster, and writes the backlog, the template docs, the agent files, `.gitignore` and (in Orca mode) `orca.yaml`, without overwriting any existing file. `init --yes` runs the same flow without prompts, and `init --backlog-only` keeps the old behaviour, which is also what `init` does without a terminal.
