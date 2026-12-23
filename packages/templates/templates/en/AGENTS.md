# AGENTS.md

How any agent, human or AI, works in the {{projectName}} repository. Read
[the constitution](docs/constitution.md) and the
[SDD](docs/sdd/README.md) chapter that covers your task before you change
anything.

## Commands

*Replace these with the real commands of the project.*

```bash
{{packageManager}} install      # install dependencies
{{packageManager}} run lint     # lint
{{packageManager}} run test     # tests
{{packageManager}} run build    # build
```

## Checks

Before asking for review, run lint, typecheck and tests and report each
command with its result. A check you could not run is reported, never skipped
silently.

## Boundaries

- Tickets use the prefix `{{ticketPrefix}}`; your ticket is your contract.
- Do not edit `.loomwork/` by hand: use the `loomwork` CLI.
- Never push to the main branch; work on a feature branch and open a pull
  request.
- Do not touch files outside your ticket's scope: file a proposal instead.
- Ask the Orchestrator rather than guess when the spec leaves a decision open.

## Where things are

| What | Where |
|---|---|
| Principles | [`docs/constitution.md`](docs/constitution.md) |
| Design | [`docs/sdd/`](docs/sdd/README.md) |
| Decisions | [`docs/decisions/`](docs/decisions/README.md) |
| Lessons | [`docs/lessons.md`](docs/lessons.md) |

## Agent instructions

<!-- loomwork:agents:begin -->
<!-- loomwork:agents:end -->
