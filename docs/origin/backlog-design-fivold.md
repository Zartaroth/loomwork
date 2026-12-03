# Backlog de tickets

Diseño del backlog con el que se planifica y se sigue el trabajo de los agentes
([orquestacion.md](orquestacion.md)). Decisión y alternativas en
[ADR-0059](../docs/decisiones/0059-backlog-en-ficheros-con-espejo-en-github.md).

> **Estado:** en uso desde el 2026-12-03: núcleo y CLI hechos (FIV-0001), GitHub
> (FIV-0002) y plugin de Orca (FIV-0003) en curso. Diseño original del 2026-12-03. Decisiones del titular: ficheros en una
> rama `backlog` dedicada, la matriz de roles de §4, GitHub Projects como espejo
> de solo lectura, y el backlog se construye **antes** que la fase 1.

## 1. Piezas

```mermaid
flowchart LR
  subgraph repo["Rama backlog (worktree .backlog/)"]
    T[tickets/FIV-NNNN.md]
    C[backlog.yaml]
  end
  CORE["@fivold/backlog<br/>(núcleo: reglas, roles, git)"]
  CLI["CLI<br/>pnpm backlog …"]
  PANEL["Plugin de Orca<br/>panel Kanban"]
  GH["GitHub Projects<br/>issues + tablero"]
  CLI --> CORE
  PANEL --> CORE
  CORE -->|lee y escribe| repo
  CORE -->|espejo| GH
  GH -.->|solo el estado de los PR| CORE
```

- **Un único escritor.** Todo cambio pasa por el núcleo `@fivold/backlog`, que
  valida, escribe, hace el commit y sincroniza. La CLI (agentes) y el panel de
  Orca (titular) son dos caras del mismo núcleo. Nadie edita los ficheros a mano.
- **Fuente de verdad:** los ficheros de la rama `backlog`. GitHub y el panel se
  derivan de ellos.

| Pieza | Dónde | Quién la construye |
|---|---|---|
| Núcleo + CLI + validador | `tools/backlog/` (`@fivold/backlog`) | Agy (BK-1) |
| Sincronización con GitHub | `tools/backlog/src/github/` | Agy (BK-2) |
| Plugin de Orca | `tools/orca-backlog/` | Agy (BK-3) |
| Carga inicial de tickets y reglas en las guías | rama `backlog`, `.agents/` | Opus (BK-4) |

`pnpm-workspace.yaml` añade `tools/*`.

## 2. Almacenamiento

### 2.1 La rama y su worktree

- Rama **huérfana** `backlog`: no comparte historia con `develop`, no se
  fusiona nunca y no la tocan los PR. Su historial es la auditoría completa:
  quién movió qué y cuándo.
- Se saca **una sola vez** como worktree en `.backlog/`, en la raíz del
  checkout principal (en `.gitignore` de `develop`). El núcleo encuentra esa
  ruta desde cualquier worktree con `git worktree list --porcelain` (el primero
  es el principal), así que un worker en su worktree escribe en el mismo sitio.
- `pnpm backlog init` crea la rama, el worktree, `backlog.yaml` y el
  `README.md`, si no existen. Es idempotente.
- Cada operación es **un commit** en `backlog`, con el mensaje
  `chore(backlog): FIV-0007 en-curso → en-revision [agy]` (y `chore(backlog): <resumen>`
  para `init` o cambios múltiples), cumpliendo `commitlint.config.cjs`. El push a
  `origin/backlog` va en segundo plano, y si falla se deja marca `.push-pending` y
  se reintenta en la siguiente operación.
- **Concurrencia:** las operaciones se serializan con un fichero de bloqueo
  (`.backlog/.lock`, creado con `O_EXCL`, con caducidad para bloqueos
  huérfanos). Todos los agentes trabajan en la misma máquina.

### 2.2 Ficheros

```
.backlog/
├─ backlog.yaml      configuración: fases, estados, campos, roles, GitHub
├─ next-id           siguiente número de ticket
├─ tickets/
│  ├─ FIV-0001.md
│  └─ …
└─ README.md         qué es esta rama y que no se edita a mano
```

Un ticket es **frontmatter YAML + cuerpo Markdown**. El cuerpo es la spec del
worker, con la plantilla de [orquestacion.md §5](orquestacion.md#5-plantilla-de-spec).
**El ticket es la spec**: no hay spec aparte.

```yaml
---
id: FIV-0007
title: API de customers y retirada de notes
type: feature            # feature | bug | fix | chore | docs | spike
phase: 1                 # 0–5 según docs/08; null = sin fase
area: [api]              # api | panel | portal | packages | e2e | docs | tools
agent: agy               # agy | sonnet | haiku | opus | titular
size: L                  # S | M | L | XL
priority: alta           # alta | media | baja
status: en-curso
deps: [FIV-0005]
parent: null             # ticket del que nace una propuesta
assignee:                # lo rellena `assign` / `start`
  dispatch: ctx_…        # dispatch de Orca del worker
  session: …             # ORCA_AGENT_SESSION_ID del worker
branch: feature/api-customers
pr: 26
github: { issue: 31, item: PVTI_… }   # lo rellena la sincronización
created: { at: 2026-12-03T22:10:00Z, by: opus }
history:
  - { at: …, by: opus,  action: create, to: backlog }
  - { at: …, by: opus,  action: move, from: backlog, to: listo }
  - { at: …, by: agy,   action: move, from: listo, to: en-curso }
comments:
  - { at: …, by: agy, text: "La migración drop_notes limpia también …" }
---
## Objetivo
…
```

Un esquema Zod valida el frontmatter. Un ticket inválido es un error de
`pnpm backlog check`.

## 3. Estados

| Estado | Columna | Significa |
|---|---|---|
| `propuesta` | Propuestas | Un worker la ha pedido; espera aprobación |
| `backlog` | Backlog | Aceptado, sin preparar |
| `listo` | Listo | Spec completa, dependencias cerradas: se puede despachar |
| `en-curso` | En curso | Un worker trabaja en él |
| `bloqueado` | Bloqueado | Parado, con motivo obligatorio |
| `en-revision` | En revisión | PR abierto, esperando la revisión de Opus |
| `hecho` | Hecho | PR fusionado |
| `descartado` | Descartado | No se hará, con motivo obligatorio |

`listo` exige que todas las `deps` estén en `hecho`. Una propuesta rechazada
pasa a `descartado` con el motivo.

## 4. Roles y permisos

### 4.1 Quién es quién

El núcleo deduce el rol de quien llama. **No se declara**:

| Rol | Cómo se reconoce |
|---|---|
| `worker` | `ORCA_AGENT_SESSION_ID` coincide con `assignee.session` de algún ticket, `ORCA_TERMINAL_HANDLE` coincide con `terminal` de `orca orchestration worker-list --environment local --json`, o `ORCA_AGENT_SESSION_ID` coincide con la sesión devuelta por `worker-show --dispatch … --json --full` (si falta `ORCA_TERMINAL_HANDLE`). Orca no expone `ORCA_DISPATCH_ID` directo en el entorno, pero sí `ORCA_AGENT_SESSION_ID`, `ORCA_TERMINAL_HANDLE` (`structworker_…`) y `ORCA_CLI_COMMAND`. El nombre (`agy`, `sonnet`, `haiku`) sale del campo `agent` del worker o del ticket asignado |
| `opus` (coordinador) | Una sesión de agente de Orca (`ORCA_AGENT_SESSION_ID`) que no coincide con ningún worker ni ticket asignado |
| `titular` | Sin `ORCA_AGENT_SESSION_ID` ni `ORCA_TERMINAL_HANDLE`: la terminal del titular o el panel de Orca |

Esta comprobación es **cooperativa**: en una sola máquina, un agente podría
editar los ficheros a mano. Lo cubren tres cosas: las guías prohíben editar
`.backlog/` sin la CLI; `check` revisa el historial y señala las transiciones
que el rol no podía hacer; y cada commit lo hace el núcleo, así que un cambio a
mano se ve en `git log`. Todas las llamadas a Orca usan `$ORCA_CLI_COMMAND`
(nunca `orca` a secas) detrás del puerto `ActorResolutionPort` / `OrcaCliPort`.

### 4.2 Matriz

| Acción | Titular | Opus | Worker (solo su ticket) |
|---|---|---|---|
| Crear ticket (`create`) | ✓ | ✓ | — |
| Proponer (`propose`: `feature`, `bug`, `fix`, `chore`, `docs`, con `parent`; para worker `parent` debe ser su ticket asignado) | ✓ | ✓ | ✓ → `propuesta` |
| Aprobar o rechazar una propuesta | ✓ | ✓ | — |
| Editar spec, campos, prioridad, dependencias | ✓ | ✓ | — |
| Asignar agente y dispatch (`assign`) | ✓ | ✓ | — |
| `listo → en-curso` (`start`) | ✓ | ✓ | ✓ |
| `en-curso → bloqueado` (`block`, con motivo) y vuelta (`unblock`) | ✓ | ✓ | ✓ |
| `en-curso → listo` y `bloqueado → listo` (desasignar: borra `assignee`, con motivo) | ✓ | ✓ | — |
| `en-curso → en-revision` (`review`, con PR) | ✓ | ✓ | ✓ |
| `en-revision → en-curso` (`request-changes`, con motivo) | ✓ | ✓ | — |
| `→ hecho` (solo desde `en-curso` para `titular`, o desde `en-revision` para `titular`/`sistema`) | ✓ | — | — |
| `→ descartado` (con motivo) | ✓ | ✓ | — |
| `descartado → backlog` (reabrir, con motivo) | ✓ | ✓ | — |
| Comentar | ✓ | ✓ | ✓ |

`hecho` lo pone **la sincronización** cuando el PR del ticket está fusionado
(actor `sistema`), o el titular a mano para trabajo sin PR.

## 5. CLI

`pnpm backlog <orden>`, con salida legible y `--json` en todas las órdenes:

| Orden | Para qué |
|---|---|
| `init` | Crea rama, worktree y configuración |
| `list [--phase N] [--status s] [--agent a] [--area x] [--mine]` | Listar |
| `show FIV-N` | Ticket completo |
| `create --title … --type … --phase … [--body-file f]` | Ticket nuevo en `backlog` |
| `propose --parent FIV-N --type feature\|bug\|fix\|chore\|docs --title … --body-file f` | Propuesta de un worker (lo que falta es `feature`) |
| `approve FIV-N` · `reject FIV-N --reason …` | Resolver una propuesta |
| `edit FIV-N [--field valor…] [--body-file f]` | Editar |
| `assign FIV-N --dispatch ctx_…` | Vincular el worker (resuelve su sesión con `worker-show`) |
| `move FIV-N <estado> [--reason …]` | Transición genérica |
| `start` · `block --reason` · `unblock` · `review --pr N` · `request-changes --reason` · `discard --reason` | Atajos de `move` |
| `comment FIV-N --text …` | Comentar |
| `whoami` | Qué rol cree el núcleo que tienes y por qué |
| `check` | Valida esquema, dependencias e historial |
| `sync [--dry-run]` | Sincroniza GitHub (§6) |
| `board` | Resumen por columnas en la terminal |

## 6. Espejo en GitHub Projects

- **Repo → GitHub.** Cada ticket que no es `propuesta` tiene su issue:
  - título `[FIV-0007] …`;
  - el cuerpo lleva una cabecera que avisa de que se edita desde el backlog y
    se sobrescribe, el enlace a `blob/backlog/tickets/FIV-0007.md` en la rama
    `backlog`, y la spec;
  - etiquetas `tipo:*`, `area:*` y `agente:*`;
  - milestone `Fase N · <nombre>` (sin milestone si `phase: null`).
  Además, un item en el Project «fivold · Backlog» con los campos de selección
  única `Estado` (los nombres de columna de `backlog.yaml`), `Fase`
  (`Fase N · <nombre>` o `Sin fase`), `Agente`, `Tamaño` y `Prioridad`, y el
  campo de texto `Áreas` (lista separada por comas). `descartado` cierra el
  issue como *not planned*, `hecho` como *completed*, y si vuelve atrás se
  reabre. Solo se actualizan en GitHub los campos que difieren.
- **GitHub → repo**, solo una cosa: el estado del PR enlazado. Si un ticket en
  `en-revision` tiene su PR fusionado, pasa a `hecho` con el actor `sistema` a
  través del núcleo. Si un ticket en `en-curso` tiene su PR fusionado, la
  sincronización no lo mueve y emite un aviso para que el coordinador lo pase a
  `en-revision`.
- **Lo editado a mano en GitHub se sobrescribe** en la siguiente
  sincronización.
- **Cuándo se sincroniza:** después de cada operación de escritura de la CLI
  (`sync --quiet` desacoplado en segundo plano, desactivable con
  `BACKLOG_DISABLE_SYNC=1`) y con una automatización de Orca cada 10 minutos
  (`orca automations create`), que además recoge los PR fusionados.
- **Coste:** usa la API de GitHub (`fetch` a REST y GraphQL v2) con el token de
  `gh` (`gh auth token`, nunca guardado en disco ni en logs), sin GitHub
  Actions: no gasta minutos del plan gratuito.
- **Requisito:** el token necesita el scope `project`. Lo concede el titular
  una vez con `gh auth refresh -s project`.
- `sync --init` crea o enlaza de forma idempotente el Project, sus campos, las
  etiquetas y los milestones si faltan, y guarda sus ids en `backlog.yaml`.

## 7. Plugin de Orca

Plugin `trusted-worker` en `tools/orca-backlog/`, con un panel en la barra
lateral. El worker de Node usa el núcleo `@fivold/backlog` y el panel solo
dibuja. Se instala con `orca plugin install tools/orca-backlog`, y el titular
aprueba sus capacidades.

### 7.1 Experiencia

- **Tablero Kanban** con las columnas de §3. Se filtra por fase con pestañas
  (Todas · Fase 0 … 5), por agente, área, tipo y prioridad, y tiene búsqueda.
  La columna `descartado` está plegada por defecto.
- **Tarjeta:**
  - identificador y título;
  - icono del agente, chips de área y tamaño, y prioridad por color;
  - insignia del PR con su estado (abierto, en revisión, fusionado);
  - indicador de dependencias pendientes;
  - **estado en vivo de su agente** (trabajando, esperando, bloqueado), que
    llega del evento `agent.status.changed`.
- **Detalle** en un panel lateral:
  - la spec en Markdown y su checklist «Hecho cuando»;
  - la cronología de historial y comentarios;
  - enlaces para abrir el PR, el worktree o el chat del worker en Orca;
  - las acciones que permite el rol.
- **Bandeja de propuestas:** contador en la cabecera y lista para aprobar,
  rechazar o convertir en subticket con un clic.
- **Arrastrar y soltar** entre columnas, solo si la transición está permitida
  (§4). Las que no lo están se muestran desactivadas, con el motivo.
- **Progreso por fase:** barra de hechos sobre el total y conteo por estado en
  la cabecera de cada pestaña.
- **Teclado:** `/` busca, `n` crea, `j`/`k` navegan y `Enter` abre.
- **Tema:** sigue el de Orca, claro u oscuro. El estilo es sobrio, con jerarquía
  clara y sin adornos.
- **Tiempo real:** el panel vigila `.backlog/` y se redibuja cuando la CLI de un
  agente cambia algo.

### 7.2 Desde el panel actúa el titular

Las acciones del panel van con el rol `titular` (§4.1). El panel no reimplementa
reglas: llama al núcleo, y si el núcleo rechaza algo, muestra el motivo.

## 8. Cómo encaja en el ciclo de orquestación

Cambia [orquestacion.md §3](orquestacion.md#3-ciclo-de-una-tarea) (lo hace BK-4):

1. Opus crea el ticket (con su spec) y lo pasa a `listo` cuando sus
   dependencias están hechas.
2. Al despachar, la spec del worker **es el fichero del ticket**
   (`--spec-file .backlog/tickets/FIV-N.md`). Opus ejecuta
   `pnpm backlog assign FIV-N --dispatch <ctx>` y el worktree se crea con su
   issue enlazado (`--issue`).
3. El worker hace `start` al empezar, `block` si se atasca, `propose` si
   encuentra algo fuera de su alcance y `review --pr N` al abrir el PR.
4. Opus revisa, y si hace falta hace `request-changes`. El titular fusiona y la
   sincronización lo marca `hecho`.

## 9. Pruebas exigidas

- **Núcleo:** pruebas unitarias del esquema, la máquina de estados, la matriz
  de roles (cada celda de §4.2), el bloqueo concurrente (dos escrituras a la
  vez), la asignación de identificadores y `check` sobre un historial
  manipulado.
- **Git:** integración contra un repositorio temporal (crear rama, worktree,
  commit, operaciones concurrentes).
- **GitHub:** la traducción ticket → issue y campos, probada con un doble del
  cliente de GitHub. Contra GitHub de verdad solo `sync --dry-run`, que hace el
  titular.
- **Plugin:** `orca plugin check` y capturas (`shot`) del panel con datos de
  ejemplo, en claro y en oscuro.
