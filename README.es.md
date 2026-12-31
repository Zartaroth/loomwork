# Loomwork

> Teje el trabajo de muchos agentes de IA en un solo proyecto.

[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)
[![Node >= 22](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](package.json)
[![npm](https://img.shields.io/npm/v/loomwork.svg)](https://www.npmjs.com/package/loomwork)

[English](README.md) · Español

## Qué es

Loomwork es un flujo de trabajo más las herramientas que hacen que se
cumpla. Mantiene un backlog basado en archivos dentro de tu repositorio, hace
cumplir quién puede hacer qué, da las mismas instrucciones a cada herramienta
de IA y muestra el trabajo en un tablero. Un modelo potente diseña y revisa,
modelos más baratos construyen, y un Owner humano decide y fusiona.

## Por qué

Los agentes rinden bien con trabajo bien definido, pero conservan mal el
contexto, se coordinan mal y no saben cuándo parar a preguntar. Sin
estructura, las specs se pierden en el historial del chat, nadie ve qué hace
cada agente, los pull requests crecen hasta que nadie puede revisarlos y cada
herramienta se desvía con sus propias instrucciones. Loomwork deja las specs,
los planes y las reglas en el repositorio, donde cada agente y cada persona
lee lo mismo ([visión](docs/sdd/01-vision-and-scope.md)).

## Roles

Un único escritor del backlog hace cumplir los roles: el core rechaza lo que
un rol no puede hacer ([roles y flujo](docs/sdd/03-roles-and-workflow.md)).

```mermaid
flowchart TD
  Owner["Owner (humano)<br/>prioridades, diseños, ADRs"]
  Orch["Orquestador<br/>specs, despacho, revisiones"]
  subgraph Workers["Workers"]
    B["Builder<br/>módulos, UIs, integraciones"]
    S["Solver<br/>tareas pequeñas que piden criterio"]
    R["Runner<br/>trabajo mecánico: regla + ejemplo"]
  end
  PR["Pull request"]
  Owner -->|aprueba diseños y ADRs| Orch
  Orch -->|despacha un ticket| B
  Orch -->|despacha un ticket| S
  Orch -->|despacha un ticket| R
  B -->|abre| PR
  S -->|abre| PR
  R -->|abre| PR
  Orch -->|revisa| PR
  Owner -->|fusiona| PR
```

El roster de `loomwork.yaml` asigna a cada rol una herramienta y un modelo.

## Inicio rápido

```bash
npx loomwork init
```

Ejecútalo dentro del repositorio que quieres configurar. Necesita Node 22 o
posterior y git. Para fijar la versión para todo el equipo, añádelo al
proyecto: `npm install --save-dev loomwork` (o `pnpm add -D loomwork`).

El instalador guiado te lleva por uno de tres modos:

- **New:** una entrevista sobre nombre, idioma, objetivo y fases.
- **From a base:** copia un repositorio plantilla y conserva sus docs.
- **Adopt:** analiza un repositorio existente y puede importar issues abiertos
  de GitHub.

Escribe la rama `loomwork` desplegada como `.loomwork/`, los documentos del
proyecto (constitución, SDD, ADRs, lecciones), `AGENTS.md` con los archivos de
cada herramienta de IA, las skills y una entrada en `.gitignore`. También
configura el plugin de Orca y el proyecto de GitHub cuando están disponibles, y
nunca hace commit fuera de `.loomwork/`. Para scripts usa `loomwork init --yes`
([instalador](docs/sdd/07-installer.md)).

### Desde el código fuente

Para probar cambios sin publicar, compila la CLI (necesita pnpm) y ejecútala
dentro del repositorio que quieres configurar:

```bash
git clone https://github.com/Zartaroth/loomwork.git
cd loomwork && pnpm install && pnpm build
cd /path/to/your-repo
node /path/to/loomwork/packages/cli/dist/loomwork.mjs init
```

## Flujo diario

¿Lo usas como Owner? Empieza por la [guía de uso](docs/guide.es.md).

Un ticket pasa por diez estados. Solo el core lo mueve, y cada transición
comprueba el rol, las dependencias y la Definition of Ready.

```mermaid
stateDiagram-v2
  state "proposed" as proposed
  state "backlog" as backlog
  state "ready" as ready
  state "planning" as planning
  state "plan-review" as planreview
  state "in-progress" as inprogress
  state "blocked" as blocked
  state "in-review" as inreview
  state "done" as done
  state "discarded" as discarded
  [*] --> proposed: propose
  [*] --> backlog: create
  proposed --> backlog: approve
  proposed --> discarded: reject
  backlog --> ready: Definition of Ready
  ready --> planning: start
  planning --> planreview: plan-submit (L, XL)
  planning --> inprogress: plan-submit (S, M)
  planreview --> inprogress: plan-approve
  planreview --> planning: plan-reject
  inprogress --> blocked: block
  blocked --> inprogress: unblock
  inprogress --> inreview: review
  inreview --> inprogress: request-changes
  inreview --> done: PR fusionado
  done --> [*]
  discarded --> [*]
```

Cualquier ticket abierto también se puede descartar con `loomwork discard`.

Lo que más ejecuta un worker (desde su propio worktree):

```bash
loomwork brief LW-0007          # el brief autocontenido del ticket
loomwork start LW-0007          # ready → planning
loomwork plan LW-0007 --file plan.md
loomwork task LW-0007 T1 --done # marca una tarea del plan
loomwork log LW-0007 --text "decisión y motivo"
loomwork verify LW-0007         # tests de contrato, checks y tablas del Report
loomwork review LW-0007 --pr 12 # → in-review
```

Lo que más ejecuta un Orquestador:

```bash
loomwork create --title "…" --type feature --role builder
loomwork dor LW-0007            # checklist de la Definition of Ready
loomwork assign LW-0007 --dispatch ctx_…
loomwork plan-approve LW-0007
loomwork request-changes LW-0007
loomwork epic list
loomwork board
```

`loomwork whoami` muestra el rol que el core te asignó, y `loomwork --help`
lista todos los comandos.

## Vistas

- **Panel de Orca:** una lista compacta en la barra lateral y un tablero Kanban
  completo como editor, con el estado en vivo de cada agente en su tarjeta
  ([`@loomwork/orca-plugin`](packages/orca-plugin/README.md)).
- **Tablero web:** `loomwork board --web` sirve la misma UI en `localhost`, con
  actualizaciones en vivo ([`@loomwork/web`](packages/web/README.md)).
- **GitHub Projects:** un espejo de solo lectura con las épicas como issues
  padre, actualizado con `loomwork sync`
  ([`@loomwork/github`](packages/github/README.md)).

`loomwork board` a secas imprime en la terminal el resumen de columnas y WIP.

## Agentes y herramientas

Las instrucciones se escriben una vez y se generan para cada herramienta
([SDD §6.1](docs/sdd/06-agent-instructions.md#61-one-source-many-tools)):

| Herramienta              | Instrucciones                              | Skills o reglas                                        |
| ------------------------ | ------------------------------------------ | ------------------------------------------------------ |
| Claude Code              | `CLAUDE.md` con `@AGENTS.md`               | `.claude/skills/<name>/SKILL.md`                       |
| Codex (OpenAI)           | `AGENTS.md`                                | `.agents/skills/<name>/`                               |
| Antigravity / Gemini CLI | `AGENTS.md` y `GEMINI.md`                  | `.agents/skills/<name>/`                               |
| Cursor                   | `AGENTS.md`                                | `.cursor/rules/loomwork-<name>.mdc`                    |
| GitHub Copilot           | `.github/copilot-instructions.md`          | `.github/instructions/loomwork-<name>.instructions.md` |
| Windsurf                 | `AGENTS.md`                                | `.windsurf/rules/loomwork-<name>.md`                   |
| Aider                    | `AGENTS.md`, `CONVENTIONS.md`              | entradas `read:` fusionadas en `.aider.conf.yml`       |
| Zed                      | `.rules` (mismo contenido que `AGENTS.md`) | `.agents/skills/<name>/`                               |

`loomwork agents sync` escribe estos archivos y `loomwork agents check` falla
cuando faltan, se editaron o están desactualizados. Los archivos generados
llevan una cabecera, y un archivo escrito por ti nunca se sobrescribe sin
`--force` ([`@loomwork/agents`](packages/agents/README.md)).

## Flujo guiado por tests

- Los criterios de aceptación se escriben primero como tests, se ven fallar y
  se confirman en un commit rojo que la CLI registra y bloquea.
- Los workers no pueden debilitar, saltar ni borrar esos tests;
  `loomwork verify` lo comprueba.
- Se ejecuta poco y se imprime poco: solo los tests afectados mientras se
  trabaja.

Detalles en [SDD 09](docs/sdd/09-test-driven-workflow.md) y
[ADR-0008](docs/decisions/0008-test-contract.md).

## Paquetes

Las dependencias apuntan hacia dentro: todo se apoya en `core`
([arquitectura](docs/sdd/02-architecture.md)).

```mermaid
flowchart BT
  config["@loomwork/config"]
  core["@loomwork/core"]
  github["@loomwork/github"]
  boardui["@loomwork/board-ui"]
  web["@loomwork/web"]
  orca["@loomwork/orca-plugin"]
  templates["@loomwork/templates"]
  agents["@loomwork/agents"]
  cli["loomwork (CLI)"]
  core --> config
  github --> core
  boardui --> core
  boardui --> github
  web --> boardui
  orca --> boardui
  templates --> core
  agents --> templates
  cli --> core
  cli --> github
  cli --> web
  cli --> templates
  cli --> agents
```

Cada paquete tiene su propio README:
[core](packages/core/README.md), [github](packages/github/README.md),
[board-ui](packages/board-ui/README.md), [web](packages/web/README.md),
[orca-plugin](packages/orca-plugin/README.md),
[templates](packages/templates/README.md), [agents](packages/agents/README.md)
y [cli](packages/cli/README.md).

## Contribuir

Lee primero la [constitución](docs/constitution.md), el
[SDD](docs/sdd/README.md) y [AGENTS.md](AGENTS.md); [lessons](docs/lessons.md)
recoge los errores que no se deben repetir.

- **Git flow:** `feature/*` desde `develop`, fusionada por pull request.
  `release/*` y `hotfix/*` terminan en `main` con una etiqueta `vX.Y.Z`. Nunca
  se hace push a `main` ni a `develop`.
- **Conventional Commits** en inglés, con el paquete como scope:
  `feat(core): …`, `fix(web): …`, `docs: …`.
- **Changesets:** todo cambio visible para el usuario añade uno con
  `pnpm changeset`.
- **Checks locales**, desde la raíz: `pnpm lint`, `pnpm typecheck`,
  `pnpm test`.
- **Publicar:** los pasos para publicar una versión en npm están en
  [docs/release.md](docs/release.md).

## Licencia

[MIT](LICENSE)
