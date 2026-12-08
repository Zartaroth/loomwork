# Rama `backlog` — no editar a mano

Esta rama huérfana almacena la fuente de verdad de los tickets del proyecto
(`tickets/<PREFIJO>-NNNN.md`), la configuración (`backlog.yaml`) y el contador
(`next-id`). No comparte historia con `develop` ni con `main`, y nunca debe
fusionarse en otras ramas.

## Regla de escritura única

**No edites estos ficheros directamente.** Todo cambio debe pasar por la CLI o la
API de `@loomwork/core`:

```bash
pnpm backlog board
pnpm backlog list
pnpm backlog show <PREFIJO>-0001
pnpm backlog check
```

El núcleo valida esquemas, dependencias, máquina de estados y permisos por rol,
serializa escrituras mediante `.lock` y registra un commit auditable por cada
operación.
