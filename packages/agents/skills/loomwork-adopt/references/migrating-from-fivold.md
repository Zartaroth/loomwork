# Migrating from Fivold

Loomwork was extracted from Fivold's workflow. A Fivold-style repository keeps
its tickets and gets them migrated; it is not re-imported by hand.

| Fivold                             | Loomwork                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| `.backlog/` folder, `backlog.yaml` | The `loomwork` orphan branch checked out as `.loomwork/`, with `loomwork.yaml` |
| Spanish state ids (`listo`, …)     | English state ids (`ready`, …), migrated by the core                           |
| Ticket prefix `FIV`                | A project-chosen prefix in `loomwork.yaml`                                     |
| Hardcoded areas and phases         | Configuration in `loomwork.yaml`; never in schemas                             |
| `agents:check`                     | `loomwork agents check`, when the command is available                         |

Fivold's lessons seed the new project's `docs/lessons.md`. Keep the ones that
still apply and rewrite the "Enforced in" column for the new project.

## Steps

1. Run `loomwork migrate` from the main checkout: it migrates the storage and
   schema idempotently and can be run again.
2. Run `loomwork check` and read every warning before continuing.
3. Do not delete the old `.backlog/` folder until the Owner has checked the result.
4. Continue with the adopt survey as usual.
