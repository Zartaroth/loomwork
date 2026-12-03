# ADR-0059 · Backlog de tickets en ficheros del repositorio, con espejo en GitHub Projects y panel en Orca

- **Estado:** Propuesta
- **Fecha:** 2026-12-03

## Contexto

El trabajo lo hacen varios agentes coordinados con Orca
([.agents/orquestacion.md](../../.agents/orquestacion.md)). Hace falta un
backlog por fases que se vea como tablero Kanban, en el que cada worker mueva su
propio ticket y proponga otros nuevos, y en el que solo el coordinador y el
titular creen, aprueben y modifiquen.

Orca 1.4 no trae un tablero así: sus Tasks son la ejecución de un Run y sus
items son de los bots. Sí enlaza cada worktree con un issue de GitHub o de
Linear, y admite plugins con panel y código propio.

## Decisión

1. **Los tickets son ficheros** (frontmatter YAML + spec en Markdown) en una
   rama huérfana `backlog`, sacada como worktree en `.backlog/`. El ticket es
   la spec del worker.
2. **Un único escritor:** el paquete `@fivold/backlog` (`tools/backlog`) valida
   esquema, transiciones y roles, escribe, hace el commit y sincroniza. La CLI
   de los agentes y el panel de Orca lo usan; nadie edita a mano.
3. **Roles deducidos del entorno de Orca:**
   - el worker solo mueve su ticket y propone otros;
   - el coordinador y el titular gestionan el backlog;
   - `hecho` llega con el PR fusionado.
4. **GitHub Projects es un espejo de solo lectura.** De GitHub solo vuelve el
   estado de los PR. No usa GitHub Actions.
5. **Plugin de Orca** con un panel Kanban para el titular.

El diseño está en [.agents/backlog.md](../../.agents/backlog.md).

## Alternativas

- **Solo GitHub Projects.** No cuesta construir nada, pero los permisos por rol
  no se pueden aplicar (cualquiera con acceso mueve cualquier tarjeta) y los
  tickets no viven en el repositorio.
- **Ficheros en `docs/backlog/` en `develop`.** El cambio de estado de un
  worker no se vería hasta fusionar su rama, cada movimiento sería un commit en
  `develop` y habría conflictos entre workers.
- **Sincronización bidireccional con GitHub.** Permitiría editar desde GitHub,
  pero con conflictos que resolver y sin los permisos por rol.
- **Linear.** Buen tablero y skill nativa en Orca, pero es otro servicio fuera
  de GitHub y los tickets no viven en el repositorio.

## Consecuencias

- Hay que mantener un paquete y un plugin propios en `tools/`. Es la parte que
  cuesta.
- Los permisos son **cooperativos**: en una sola máquina, un agente podría
  editar los ficheros a mano. `backlog check` y el historial de la rama lo
  delatan.
- El token de `gh` necesita el scope `project`.
- La fase 1 espera a que el backlog funcione (decisión del titular).
