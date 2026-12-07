import { BacklogError } from './errors.ts';
import type { BacklogConfig, TicketFrontmatter } from './types.ts';

/**
 * Expresión regular de los ids de ticket de un backlog concreto (`<PREFIJO>-NNNN`, ≥ 4 dígitos).
 */
export function ticketIdRegexFor(prefix: string): RegExp {
  return new RegExp(`^${prefix}-\\d{4,}$`);
}

/**
 * Mensaje (en español) para un id que no pertenece al prefijo configurado.
 */
export function invalidTicketIdMessage(id: string, prefix: string): string {
  return `Identificador "${id}" inválido: el prefijo configurado es ${prefix}, usa el formato ${prefix}-NNNN (p. ej. ${prefix}-0007).`;
}

/**
 * Lanza `VALIDATION_ERROR` si `id` no tiene el prefijo configurado.
 */
export function assertTicketIdMatchesPrefix(id: string, prefix: string): void {
  if (!ticketIdRegexFor(prefix).test(id)) {
    throw new BacklogError('VALIDATION_ERROR', invalidTicketIdMessage(id, prefix));
  }
}

/**
 * Comprueba un ticket contra el vocabulario de su propio backlog: prefijo de los ids
 * (propio, `deps` y `parent`), áreas de `fields.areas`, fase declarada en `phases`
 * y rol presente en `roster` (o `owner`).
 * Devuelve una lista de problemas, vacía si el ticket es coherente.
 */
export function validateTicketAgainstConfig(
  fm: Pick<TicketFrontmatter, 'id' | 'area' | 'phase' | 'deps' | 'parent' | 'role'>,
  config: BacklogConfig,
): string[] {
  const problems: string[] = [];
  const prefix = config.project.ticketPrefix;
  const idRegex = ticketIdRegexFor(prefix);

  const referencedIds: Array<[string, string]> = [['id', fm.id]];
  for (const dep of fm.deps) referencedIds.push(['deps', dep]);
  if (fm.parent !== null) referencedIds.push(['parent', fm.parent]);
  for (const [field, value] of referencedIds) {
    if (!idRegex.test(value)) {
      problems.push(`${field}: ${invalidTicketIdMessage(value, prefix)}`);
    }
  }

  const areas = new Set<string>(config.fields.areas);
  for (const area of fm.area) {
    if (!areas.has(area)) {
      problems.push(
        `el área "${area}" no está declarada en fields.areas (${config.fields.areas.join(', ')}).`,
      );
    }
  }

  const validRoles = new Set<string>([...Object.keys(config.roster), 'owner']);
  if (!validRoles.has(fm.role)) {
    problems.push(
      `el rol "${fm.role}" no está declarado en el roster (${[...validRoles].join(', ')}).`,
    );
  }

  if (fm.phase !== null && !config.phases.some((p) => p.id === fm.phase)) {
    problems.push(
      `la fase ${fm.phase} no existe en la configuración (fases: ${config.phases.map((p) => p.id).join(', ')}).`,
    );
  }

  return problems;
}

/**
 * Lanza `VALIDATION_ERROR` si el ticket no encaja con la configuración de su backlog.
 */
export function assertTicketMatchesConfig(
  fm: Parameters<typeof validateTicketAgainstConfig>[0],
  config: BacklogConfig,
): void {
  const problems = validateTicketAgainstConfig(fm, config);
  if (problems.length > 0) {
    throw new BacklogError('VALIDATION_ERROR', `${fm.id}: ${problems.join(' ')}`);
  }
}
