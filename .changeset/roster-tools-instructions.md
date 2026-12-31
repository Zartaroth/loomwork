---
'loomwork': patch
'@loomwork/agents': patch
'@loomwork/core': patch
---

Changing the tool behind a role no longer leaves it without instructions. `agents sync` generates the roster tools plus `agents.tools`, `agents check` fails naming the role, the tool and the command to run, `config set` refuses an unknown roster tool and lists the known ones, and says to run `loomwork agents sync` when new files are needed.
