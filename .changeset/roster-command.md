---
'loomwork': minor
'@loomwork/agents': minor
'@loomwork/core': minor
---

Changing the AI of a worker is one command: `loomwork roster show` and `loomwork roster set <role> <tool> [--model] [--effort]` (Owner and Orchestrator). `set` refuses an unknown tool, warns when it is not installed, drops the model of the previous brand, and regenerates the instructions like `agents sync`. `roster.<role>.fallback` lists substitutes and `loomwork roster fallback <role> [--use]` proposes the first installed one; nothing applies it alone. `workflow.merge` (`owner` by default, or `orchestrator`) says who merges, and the generated `AGENTS.md` block and skills state it. The orchestrator skill dispatches with the tool, model and effort of the roster. Installer defaults use current model ids.
