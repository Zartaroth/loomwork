# @loomwork/agents

The single source of the Loomwork agent skills (`skills/`, Agent Skills format) and
the generator that turns them into each AI tool's own files. See
[SDD §6.1](../../docs/sdd/06-agent-instructions.md#61-one-source-many-tools) for the
output path of every tool.

```ts
import { generateAgentFiles, resolveTools, syncAgentFiles } from '@loomwork/agents';

const { tools } = resolveTools({ rosterTools: ['claude', 'codex'] });
const files = generateAgentFiles({ tools, agentsMd: null, templateVars }); // pure, no I/O
syncAgentFiles({ root, tools, templateVars, dryRun: true }); // reads and writes files
```

The CLI exposes it as `loomwork agents sync` and `loomwork agents check`.

## Layout

| Folder                   | Contents                                                                     |
| ------------------------ | ---------------------------------------------------------------------------- |
| `skills/`                | The skills (source of truth)                                                 |
| `scripts/`               | `bundle.mjs` compiles `skills/` into `src/embedded/skills.generated.ts`      |
| `src/embedded/`          | Typed access to the embedded skills                                          |
| `src/generator/`         | Pure `generateAgentFiles`, the path table, headers and the `AGENTS.md` block |
| `src/generator/targets/` | One module per tool                                                          |
| `src/tools/`             | Tool selection: roster, `agents.tools`, `--tools`                            |
| `src/sync/`              | The only code that touches the disk: plan, write, remove, check              |

## Scripts

- `pnpm --filter @loomwork/agents run build` regenerates the embedded skills module
  after you change anything under `skills/`.
- `pnpm --filter @loomwork/agents run bundle:check` fails when that module is stale.
