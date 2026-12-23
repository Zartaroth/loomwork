# AGENTS.md

Cómo trabaja cualquier agente, persona o IA, en el repositorio de
{{projectName}}. Lee [la constitución](docs/constitution.md) y el capítulo del
[SDD](docs/sdd/README.md) que cubre tu tarea antes de cambiar nada.

## Comandos

*Sustitúyelos por los comandos reales del proyecto.*

```bash
{{packageManager}} install      # instalar dependencias
{{packageManager}} run lint     # lint
{{packageManager}} run test     # pruebas
{{packageManager}} run build    # compilar
```

## Comprobaciones

Antes de pedir revisión, ejecuta lint, comprobación de tipos y pruebas, e
informa de cada comando con su resultado. Una comprobación que no pudiste
ejecutar se comunica, nunca se omite en silencio.

## Límites

- Los tickets usan el prefijo `{{ticketPrefix}}`; tu ticket es tu contrato.
- No edites `.loomwork/` a mano: usa la CLI `loomwork`.
- Nunca hagas push a la rama principal; trabaja en una rama de funcionalidad y
  abre una pull request.
- No toques archivos fuera del alcance de tu ticket: abre una propuesta.
- Pregunta al Orchestrator en lugar de adivinar cuando la especificación deja
  una decisión abierta.

## Dónde está cada cosa

| Qué | Dónde |
|---|---|
| Principios | [`docs/constitution.md`](docs/constitution.md) |
| Diseño | [`docs/sdd/`](docs/sdd/README.md) |
| Decisiones | [`docs/decisions/`](docs/decisions/README.md) |
| Lecciones | [`docs/lessons.md`](docs/lessons.md) |

## Instrucciones de agentes

<!-- loomwork:agents:begin -->
<!-- loomwork:agents:end -->
