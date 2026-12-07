---
'@loomwork/core': minor
'@loomwork/orca-plugin': minor
---

Replace hardcoded Fivold actor names (`titular`, `opus`, `agy`, `sonnet`, `haiku`, `sistema`) with generic roles (`owner`, `orchestrator`, `worker`, `system`) and dynamic roster tiers (`worker:<tier>`), fail-closed 5-step identity resolution (`worktree` → `orca-worker` → `env` `LOOMWORK_ROLE`/`LOOMWORK_TIER` → `orca-session` → `main-checkout`), `ticket.role` replacing `ticket.agent` (`--role` flags on CLI), `assignee.worktree` recorded by `assign` / `assign --worktree`, `whoami` reporting role/tier/ownedTicketId/rule, migration `0004-generic-roles` (schemaVersion 4, dropping `fields.agents`), GitHub mirror `role:<role>` labels and Project field options, and `@loomwork/orca-plugin` UI displaying roles with roster tool/model tooltips.
