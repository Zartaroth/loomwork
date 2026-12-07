# `@loomwork/orca-plugin` — Plugin de Orca (Panel + Vista grande)

Plugin para Orca que ofrece dos vistas sincronizadas del backlog de Fivold
(`.backlog/`) sobre el núcleo único `@loomwork/core`:

1. **Panel lateral adaptable**:
   - Por debajo de **720 px**, muestra una **lista compacta agrupada por estado**
     (con grupos plegables persistidos en `storage`, filas de dos líneas con
     identificador, título, agente, tamaño, PR, dependencias y estado en vivo, y
     filtros plegados tras un botón).
   - A partir de **720 px**, muestra el tablero Kanban completo.
2. **Vista grande en pestaña (`customEditors`)**:
   - Editor personalizado para `.backlog/tablero.fivoldboard` (`.fivoldboard`)
     que abre el tablero Kanban completo a todo el ancho con filtros en una
     sola fila y columnas anchas.
   - Se abre con el botón **«Abrir en grande»** de la cabecera del panel o con
     el comando de paleta **«Backlog: abrir tablero»** (`editor.open`).
   - Al hacer clic en una tarjeta del editor, el detalle se abre en el panel de
     la barra lateral (con botón **«← Volver»** / **«← Volver a la lista»**),
     manteniendo la tarjeta resaltada en la vista grande; si el panel no está
     visible, usa como respaldo el drawer lateral dentro del propio editor.

## Qué ofrece

- **Tablero Kanban de 8 estados** (`Propuestas`, `Backlog`, `Listo`, `En curso`,
  `Bloqueado`, `En revisión`, `Hecho`, y `Descartado` plegada por defecto).
- **Pestañas por fase** (`Todas`, `Fase 0..5`) con barra de progreso y conteo por
  estado.
- **Filtros combinables** por agente, área, tipo, prioridad y búsqueda de texto.
- **Tarjetas informativas**: identificador, título, prioridad por color, icono del
  agente, chips de área y tamaño, insignia de PR con estado cacheado vía
  `gh pr view` (sin bloquear el panel), indicador de dependencias pendientes y
  punto de estado en vivo del agente asignado (`agent.status.changed`).
- **Detalle lateral**: spec en Markdown con checklist «Hecho cuando» interactivo,
  cronología unificada de historial y comentarios, enlaces a PR, worktree y chat
  del worker en Orca, y acciones permitidas calculadas por `@loomwork/core`.
- **Bandeja de propuestas**: contador en cabecera para aprobar, rechazar con
  motivo o convertir en subticket.
- **Arrastrar y soltar** validado contra el núcleo (`getAllowedTransitions`):
  las columnas no permitidas se muestran desactivadas con el motivo exacto del
  núcleo y solicitan diálogo cuando una transición exige motivo o número de PR.
- **Creación y edición de tickets** desde el panel y **atajos de teclado**:
  `/` (buscar), `n` (nuevo ticket), `j`/`k` (navegar tarjetas) y `Enter` (abrir
  detalle), más `Esc` para cerrar.
- **Tiempo real y tema**: vigila `.backlog/` ante cambios de la CLI y adapta su
  paleta a los tokens `--orca-*` (claro y oscuro).

## Instalación

El plugin se instala desde un paquete autocontenido. Orca no admite enlaces
simbólicos dentro del plugin, y pnpm enlaza el workspace con ellos, así que
`plugin install` sobre la carpeta fuente falla. El paquete lleva el núcleo en
`vendor/` y no necesita `node_modules`.

```bash
# Genera packages/orca-plugin/dist/fivold-backlog/ (sin node_modules, .orca, dist ni coverage)
pnpm --filter @loomwork/orca-plugin run package

# Instalar por primera vez (Orca imprime la huella que hay que aprobar)
$ORCA_CLI_COMMAND plugin install ./packages/orca-plugin/dist/fivold-backlog
$ORCA_CLI_COMMAND plugin install ./packages/orca-plugin/dist/fivold-backlog --approve <fingerprint>

# Actualizar una instalación existente tras regenerar el paquete
$ORCA_CLI_COMMAND plugin update
```

Al instalar o cargar el plugin, Orca pedirá aprobar la ejecución `trusted-worker`
y las siguientes capacidades:

| Capacidad | Por qué se solicita |
|---|---|
| `workspace:read` | Leer el workspace enfocado (`workspace.readContext`) y listar worktrees (`workspace.list`) para localizar `.backlog/` y detectar qué worktree corresponde a cada rama. |
| `workspace:write` | Abrir el worktree asociado a un ticket (`workspace.open`), abrir la vista grande del tablero (`editor.open` sobre `.backlog/tablero.fivoldboard`) o enfocar el chat/terminal de un worker (`terminal.focus`). |
| `agent:read` | Suscribirse a `agent.status.changed` y consultar `agents.list` para mostrar el estado en vivo de cada worker en su tarjeta. |
| `settings:own` | Leer el ajuste `backlogPath` como ruta manual o respaldo cuando el workspace activo no pertenece a un repositorio con `.backlog/`. |
| `storage:own` | Persistir la caché de estados de PR (`gh pr view`) y el estado visual del panel entre recargas. |

### Ajuste `backlogPath`

Por defecto (`""`), el worker localiza `.backlog/` automáticamente a partir del
workspace activo en Orca mediante `resolveBacklogLocations` de `@loomwork/core`.
Si se configura `backlogPath` en **Ajustes → Fivold Backlog**, se usa esa ruta
(útil para abrir un backlog alternativo o de demostración).

## Identidad (`titular`)

Todas las mutaciones del panel pertenecen al rol `titular` (`.agents/backlog.md`
§4.1 y §7.2). Para evitar que el proceso worker del plugin herede variables como
`ORCA_AGENT_SESSION_ID` u `ORCA_TERMINAL_HANDLE` si Orca fue lanzado desde una
sesión de agente, `src/worker/identity.ts`:

1. Construye explícitamente `TITULAR_ACTOR` (`role: 'titular'`, `actor: 'titular'`)
   y lo pasa como `actorOverride` a `BacklogService` y a las consultas puras
   (`getAllowedTransitions`, `canActorPerformAction`).
2. Sanea `ORCA_AGENT_SESSION_ID` y `ORCA_TERMINAL_HANDLE` de la copia del entorno
   pasada al servicio mediante `buildSanitizedPluginEnv`.

## Desarrollo

El worker importa el núcleo desde `vendor/backlog-core.mjs` (bundle ESM
autocontenido generado con `esbuild` a partir de `@loomwork/core`, para que el
plugin funcione al instalarse fuera del monorepo sin `node_modules/`). El panel
se compila en `panel/app.js` (desde `src/panel/main.ts`) y `panel/styles.css`, y
el editor personalizado comparte el mismo UI desde `src/editor/main.ts`
compilado en `editor/app.js` y `editor/styles.css` (ambos a partir de
`src/panel/mount.ts` y `src/panel/styles/index.css`). Tras cada mutación con
éxito, el worker lanza en segundo plano `pnpm backlog sync --quiet` (se puede
desactivar con `BACKLOG_DISABLE_SYNC=1`).

El script `bundle:check` (incluido en `test:unit` / `pnpm test`) recompila los
artefactos (`vendor/backlog-core.mjs`, `panel/app.js`, `panel/styles.css`,
`editor/app.js` y `editor/styles.css`) en un directorio temporal y falla si alguno
está desfasado respecto a `@loomwork/core` o las fuentes compartidas.

```bash
# Regenerar vendor/backlog-core.mjs, panel/app.js y panel/styles.css
pnpm --filter @loomwork/orca-plugin run build

# Comprobar que los bundles versionados coinciden byte a byte con las fuentes
pnpm --filter @loomwork/orca-plugin run bundle:check

# Comprobaciones del paquete
pnpm --filter @loomwork/orca-plugin run lint
pnpm --filter @loomwork/orca-plugin run typecheck
pnpm --filter @loomwork/orca-plugin run test

# Validación y pruebas con Orca CLI
$ORCA_CLI_COMMAND plugin validate packages/orca-plugin --json
$ORCA_CLI_COMMAND plugin check packages/orca-plugin --json
$ORCA_CLI_COMMAND plugin test packages/orca-plugin --json
```

### Pruebas en desarrollo sin pisar el plugin instalado (`fivold-backlog-dev`)

`orca plugin dev load` sustituye cualquier plugin instalado que comparta el mismo
`id` (`local.fivold-backlog`). Para probar cambios o tomar capturas con `dev load`
sin dejar al titular sin su panel instalado:

1. Empaqueta el plugin (`pnpm --filter @loomwork/orca-plugin run package`) y copia
   `packages/orca-plugin/dist/fivold-backlog/` a una carpeta temporal fuera del
   repositorio (por ejemplo `/tmp/fivold-backlog-dev/`).
2. En `/tmp/fivold-backlog-dev/orca-plugin.json`, cambia `"id"` a
   `"fivold-backlog-dev"` y `"name"` a `"Backlog (dev)"` (conservando las mismas
   5 capacidades).
3. Carga esa copia temporal (`$ORCA_CLI_COMMAND plugin dev load /tmp/fivold-backlog-dev --json`)
   y descárgala al terminar (`$ORCA_CLI_COMMAND plugin dev unload /tmp/fivold-backlog-dev --json`).
