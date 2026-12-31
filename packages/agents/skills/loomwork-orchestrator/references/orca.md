# Orca mode (Orca only)

These commands belong to the Orca orchestration CLI. Other tools use manual mode.

## Dispatch

1. Read the role's entry with `loomwork roster show --json` and start the worker
   with the ticket brief as its task, passing the tool, model and effort of the
   roster (leave out a flag the entry does not have):
   `orca orchestration worker-start --spec "<brief>" --worktree new --agent <tool> --model <model> --effort <effort> --json`
2. Link the ticket to the dispatch with
   `loomwork assign <ID> --dispatch <ctx_…> --worktree <path>`.
3. The worker starts the ticket itself with `loomwork start`; do not move it for them.

## Mailbox

- Workers `ask`, `send` and finish with `worker_done`. Orca wakes you; never poll
  and never read a worker's terminal.
- Answer a question by its message id: `orca orchestration reply --id <msg> --body "…"`.
- Release a finished worker with `orca orchestration worker-release`.
- A plan waiting in plan-review is announced by the worker's question: approve
  or reject it, then reply.
- A dispatch without an assigned ticket fails closed: `loomwork whoami` shows
  the worker without ownership. Assign first.

## Plugin

A dev build of the Orca plugin uses `loomwork orca package --dev` and a `-dev`
id, never the installed plugin id.
