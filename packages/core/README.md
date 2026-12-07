# `@loomwork/core`

Núcleo, validador y CLI (`pnpm backlog …`) del backlog de tickets en la rama
huérfana `backlog` (worktree `.backlog/`). Es el **único escritor** permitido:
tanto la CLI de los agentes como la futura sincronización con GitHub (BK-2) y el
plugin Kanban de Orca (BK-3) operan a través de este paquete.

## CLI (`pnpm backlog`)

Funciona desde cualquier worktree del repositorio (`git worktree list --porcelain`
resuelve el checkout principal y su `.backlog/`). Todas las órdenes aceptan
`--json` para consumo programático.

```bash
# Inicialización idempotente (crea rama huérfana `backlog` y `.backlog/`)
pnpm backlog init [--name <nombre>] [--prefix LW] [--areas core,docs,repo] [--phases fases.yaml]

# Diagnóstico de identidad y validación
pnpm backlog whoami
pnpm backlog check
pnpm backlog board [--phase 1]

# Lectura
pnpm backlog list [--phase 1] [--status listo] [--agent agy] [--area api] [--mine]
pnpm backlog show FIV-0007

# Gestión (titular / opus)
pnpm backlog create --title "API de customers" --type feature --phase 1 --area api --agent agy --size L --priority alta --body-file spec.md
pnpm backlog edit FIV-0007 --priority alta --deps FIV-0005
pnpm backlog assign FIV-0007 --dispatch ctx_...
pnpm backlog approve FIV-0008
pnpm backlog reject FIV-0008 --reason "Duplicado de FIV-0005"
pnpm backlog request-changes FIV-0007 --reason "Falta cubrir error 409"
pnpm backlog discard FIV-0007 --reason "Sustituido por FIV-0012"

# Flujo de trabajo (titular / opus / worker sobre su ticket)
pnpm backlog start FIV-0007 [--branch feature/api-customers]
pnpm backlog block FIV-0007 --reason "Bloqueado por migración pendiente"
pnpm backlog unblock FIV-0007
pnpm backlog review FIV-0007 --pr 26 [--branch feature/api-customers]
pnpm backlog comment FIV-0007 --text "Migración verificada en local."
pnpm backlog propose --parent FIV-0007 --type bug --title "Limpiar índice huérfano"

# Transición genérica
pnpm backlog move FIV-0007 listo [--reason "..."] [--pr 26]

# Sincronización GitHub Projects
pnpm backlog sync --init [--dry-run] [--owner Zartaroth] [--repo fivold-platform]
pnpm backlog sync [--dry-run] [--quiet]
```

### Variables de entorno relevantes

- `ORCA_AGENT_SESSION_ID`: identificador de sesión de agente en Orca.
- `ORCA_TERMINAL_HANDLE`: manejador de terminal/worker en Orca (p. ej. `structworker_...`).
- `ORCA_CLI_COMMAND`: ruta exacta al ejecutable `orca` usado para consultar `worker-list` y `worker-show`.
- `BACKLOG_DISABLE_PUSH=1`: desactiva el `git push origin backlog` en segundo plano (útil en pruebas o trabajo offline).
- `BACKLOG_DISABLE_SYNC=1`: desactiva la ejecución automática de `backlog sync --quiet` en segundo plano tras las operaciones que escriben en `.backlog/`.

## Sincronización con GitHub Projects (`sync`)

La sincronización mantiene en GitHub un **espejo de solo lectura** del backlog sin usar GitHub Actions. Usa `fetch` contra las APIs REST y GraphQL v2 de GitHub con el token devuelto por `gh auth token` (que nunca se escribe en disco ni en los logs). El token requiere el scope `project` (`gh auth refresh -s project`).

1. **Inicialización idempotente (`pnpm backlog sync --init`):**
   - Crea o enlaza el Project v2 del usuario con el repositorio. El título es `github.projectTitle` de `loomwork.yaml` o, si falta, `<project.name> · Backlog`. El owner y el repositorio salen de `github.owner`/`github.repo` o, si faltan, del remote `origin`; `--owner` y `--repo` los sobrescriben. Sin ninguno de ellos el comando falla (no hay valores por defecto). Si la configuración ya guarda `projectId`, se reutiliza ese Project.
   - Crea los campos de selección única `Estado` (8 columnas), `Fase` (`Fase N · <nombre>` y `Sin fase`), `Agente`, `Tamaño` y `Prioridad`, y el campo de texto `Áreas`.
   - Crea las etiquetas `tipo:*`, `area:*` y `agente:*`, y los milestones `Fase N · <nombre>`.
   - Guarda los identificadores en la sección `github:` de `.backlog/backlog.yaml`.
2. **Sincronización (`pnpm backlog sync [--dry-run] [--quiet]`):**
   - **GitHub → repo:** consulta los PR de tickets en `en-revision`; si el PR está fusionado, ejecuta la transición a `hecho` con actor `sistema` a través del núcleo. Si un ticket en `en-curso` tiene su PR fusionado, emite un aviso sin moverlo para que el coordinador lo pase a `en-revision`.
   - **Repo → GitHub:** omite los tickets en `propuesta`; para el resto crea o actualiza únicamente lo que difiere en issue (`[FIV-NNNN] <título>`, aviso + enlace a `blob/backlog/tickets/FIV-NNNN.md` + spec, etiquetas, milestone), estado (`hecho` → _completed_, `descartado` → _not planned_, reapertura si vuelve atrás) e item/campos del Project v2. Guarda `github: { issue, item }` en el ticket con un commit del núcleo (actor `sistema`).
3. **Automatización programada en Orca (cada 10 minutos):**

> La automatización «Backlog · sync con GitHub» de Orca se ejecuta cada 10 minutos
> sobre el checkout principal (`--workspace-mode existing`). La sincronización va
> en el `--precheck`: si `pnpm backlog sync --json` termina bien y sin avisos, el
> precheck sale con 1 y Orca **no lanza ningún agente**, así que no gasta tokens.
> Solo si hay avisos o error se despierta un agente Haiku (`--effort low`) que los
> resume sin cambiar nada. La crea el coordinador con
> `orca automations create --name "Backlog · sync con GitHub" --trigger "*/10 * * * *" --workspace "path:<checkout principal>" --workspace-mode existing --provider claude --extra-agent-args="--model claude-haiku-5-5 --effort low" --precheck "<comando>" --precheck-timeout 120 --prompt "<resumen de avisos>"`,
> donde `<comando>` es
> `pnpm -s backlog sync --json 2>/dev/null | node -e "…process.exit(r.ok&&r.result.warnings.length===0?1:0)…"`
> (el texto exacto se ve con `orca automations show --id <id>`).

## API pública (`@loomwork/core`)

Exportada desde `src/index.ts` para BK-2 y BK-3:

```ts
import {
  BacklogService,
  getAllowedTransitions,
  evaluateTransition,
  canActorPerformAction,
  parseTicket,
  serializeTicket,
  runBacklogCheck,
} from '@loomwork/core';

const service = new BacklogService({ cwd: process.cwd() });

// Consultar transiciones permitidas para desactivar columnas en el tablero (BK-3)
const options = await service.allowedTransitions('FIV-0007');
// o de forma pura:
// const options = getAllowedTransitions(ticket.frontmatter, actor, ticketsById);

// Ejecutar una transición como sincronización automática (`sistema`) en BK-2
const systemService = new BacklogService({
  cwd: process.cwd(),
  actorOverride: {
    role: 'sistema',
    actor: 'sistema',
    sessionId: null,
    dispatchId: null,
    terminalHandle: null,
    orcaAgent: null,
    reason: 'Sincronización automática de PR fusionado',
  },
});
await systemService.move('FIV-0007', 'hecho');
```

## Pruebas

```bash
pnpm --filter @loomwork/core run lint
pnpm --filter @loomwork/core run typecheck
pnpm --filter @loomwork/core run test:unit
pnpm --filter @loomwork/core run test:integration
```
