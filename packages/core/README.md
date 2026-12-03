# `@fivold/backlog`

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
pnpm backlog init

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

# Sincronización GitHub (pendiente de BK-2)
pnpm backlog sync [--dry-run]
```

### Variables de entorno relevantes

- `ORCA_AGENT_SESSION_ID`: identificador de sesión de agente en Orca.
- `ORCA_TERMINAL_HANDLE`: manejador de terminal/worker en Orca (p. ej. `structworker_...`).
- `ORCA_CLI_COMMAND`: ruta exacta al ejecutable `orca` usado para consultar `worker-list` y `worker-show`.
- `BACKLOG_DISABLE_PUSH=1`: desactiva el `git push origin backlog` en segundo plano (útil en pruebas o trabajo offline).

## API pública (`@fivold/backlog`)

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
} from '@fivold/backlog';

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
pnpm --filter @fivold/backlog run lint
pnpm --filter @fivold/backlog run typecheck
pnpm --filter @fivold/backlog run test:unit
pnpm --filter @fivold/backlog run test:integration
```
