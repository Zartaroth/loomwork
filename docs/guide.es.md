# Usar Loomwork en el día a día

[English](guide.md) · Español

Para el **Owner**: la persona que decide qué se hace. Cada comando se ejecuta
dentro del proyecto. Si Loomwork es una dependencia del proyecto, pon `npx` o
`pnpm` delante.

## En un minuto

1. Le pides algo al orquestador, en su chat y con tus palabras.
2. Él escribe los tickets y los reparte a otras IA, cada una en su propia copia
   del código.
3. Cada una abre un pull request y el orquestador lo revisa.
4. Tú decides lo que solo tú puedes decidir y sigues el trabajo en el tablero.

Nunca edites `.loomwork/` a mano.

## Empezar un proyecto

```bash
cd mi-proyecto
npx loomwork init
```

Pregunta por el proyecto, las IA que tienes y el idioma. Si el repositorio ya
tiene código, elige **Adopt**. Después abre un chat de tu orquestador en la
carpeta principal del proyecto y dile qué quieres.

## Ver el trabajo

| Dónde           | Cómo                                              | Sirve para                             |
| --------------- | ------------------------------------------------- | -------------------------------------- |
| Orca, lateral   | El panel **Loomwork**                             | Seguir el trabajo mientras chateas     |
| Orca, grande    | Comando **Loomwork: open board**                  | Mover y crear tickets                  |
| Navegador       | `loomwork board --web` en la carpeta del proyecto | Pantalla completa, o trabajar sin Orca |
| Terminal        | `loomwork board`, `loomwork list`                 | Un vistazo rápido                      |
| GitHub Projects | `loomwork sync` lo mantiene al día                | Compartirlo; es una copia de lectura   |

El tablero del navegador se abre solo y funciona hasta que pulses `Ctrl+C`. En él
y en el plugin **actúas como Owner**: lo que cambias es real. La dirección lleva
una clave, así que no la compartas.

## Lo que te espera a ti

- **Revisión del plan:** un ticket grande no empieza hasta que se aprueba su
  plan. Normalmente lo hace el orquestador, y te pregunta si la decisión es tuya.
- **Bloqueado:** el ticket dice por qué.
- **En revisión:** hay un pull request abierto. Fusiona el Owner, salvo que
  `workflow.merge` se lo dé al orquestador.
- **Propuestas:** ideas de los workers. Apruébalas o recházalas.

## Qué decirle al orquestador

- «Añade una exportación de clientes. Pregúntame lo que no sepas.»
- «¿Qué está en curso y qué necesitas de mí?»
- «Para cuando termines el ticket actual.»
- «A partir de ahora haz X. Escríbelo en AGENTS.md.» Una regla que solo está en
  el chat se pierde al cambiar de IA.

## Cambiar de IA

El roster de `loomwork.yaml` dice qué IA hace cada rol. Los tickets, las reglas y
los documentos son del proyecto, así que se quedan.

```bash
loomwork roster show
loomwork roster set builder codex --model <modelo> --effort <nivel>
loomwork agents check
```

`roster set` comprueba la herramienta, avisa si no está instalada, quita el
modelo de la IA anterior y escribe las instrucciones de la nueva (lista los
archivos que cambió). Herramientas: `claude`, `codex`, `antigravity`, `cursor`,
`copilot`, `windsurf`, `aider`, `zed`.

**Un worker:** nada más. El siguiente dispatch usa la nueva IA.

**Cuando se acaba un límite:** lista sustitutos por orden de preferencia:
`loomwork config set roster.builder.fallback '[{"tool":"claude"}]'`. `loomwork roster fallback builder` dice
cuál usaría, el primero instalado; `--use` lo aplica y la IA reemplazada pasa al final de la lista, para poder
volver. Nada cambia solo.

**Quién fusiona:** tú, por defecto. Para que lo haga el orquestador, ejecuta
`loomwork config set workflow.merge '"orchestrator"'` y luego
`loomwork agents sync`: todas las instrucciones lo dicen.

**El orquestador:**

1. Pide al actual: «Escribe en AGENTS.md y en los tickets todo lo que necesite el
   próximo orquestador».
2. Cambia `roster.orchestrator` (`loomwork config set roster.orchestrator '{"tool":"codex"}'`, luego `loomwork agents sync`) y confirma los archivos generados.
3. Cierra el chat anterior. Dos orquestadores a la vez se estorban.
4. Abre la nueva IA en la **carpeta principal** del proyecto y dile: «Eres el
   orquestador de este proyecto. Carga la skill loomwork-orchestrator, ejecuta
   `loomwork whoami` y `loomwork board`, y dime qué está pendiente».
5. `whoami` debe responder `orchestrator`. Fuera de Orca dice `owner`: arranca la
   IA con `LOOMWORK_ROLE=orchestrator`.

Pronto será un solo comando ([ADR-0011](decisions/0011-role-handover.md)).

## Actualizar

```bash
npm install --save-dev loomwork@latest   # o pnpm add -D loomwork@latest
npx loomwork upgrade
```

`upgrade` actualiza el backlog, las instrucciones y el plugin de Orca. Si el
plugin pide permisos nuevos, Orca te pide que los apruebes.

## Cuando algo se ve mal

| Lo que ves                               | Qué hacer                                                                                             |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| El panel enseña otro proyecto            | Se corrige después de la 0.2.2: actualiza. Mientras, mira el nombre de la cabecera antes de escribir  |
| El panel se corta                        | Se corrige después de la 0.2.2: actualiza. Mientras, ensancha la barra o usa **Loomwork: open board** |
| GitHub está atrasado                     | `loomwork sync`                                                                                       |
| Una IA no puede hacer algo con un ticket | `loomwork whoami` en su carpeta dice qué rol tiene                                                    |
| Dudas de si el backlog está bien         | `loomwork check`                                                                                      |
| Una IA ignora las reglas                 | `loomwork agents check` y después `loomwork agents sync`                                              |

Más: [roles y flujo](sdd/03-roles-and-workflow.md),
[backlog](sdd/04-backlog-model.md), `loomwork --help`.
