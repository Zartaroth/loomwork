import {
  BacklogError,
  type TicketArea,
  type TicketId,
  type TicketPhase,
  type TicketRole,
} from '../shared/index.ts';
import type { BacklogConfig } from './types.ts';

export interface TicketConfigValidationTarget {
  id: TicketId;
  area: TicketArea[];
  phase: TicketPhase;
  deps: TicketId[];
  parent: TicketId | null;
  role: TicketRole;
}

/**
 * Regular expression of the ticket ids of a given backlog (`<PREFIX>-NNNN`, ≥ 4 digits).
 */
export function ticketIdRegexFor(prefix: string): RegExp {
  return new RegExp(`^${prefix}-\\d{4,}$`);
}

/**
 * Message for an id that does not belong to the configured prefix.
 */
export function invalidTicketIdMessage(id: string, prefix: string): string {
  return `Invalid identifier "${id}": the configured prefix is ${prefix}, use the format ${prefix}-NNNN (e.g. ${prefix}-0007).`;
}

/**
 * Throws `VALIDATION_ERROR` if `id` does not have the configured prefix.
 */
export function assertTicketIdMatchesPrefix(id: string, prefix: string): void {
  if (!ticketIdRegexFor(prefix).test(id)) {
    throw new BacklogError('VALIDATION_ERROR', invalidTicketIdMessage(id, prefix));
  }
}

/**
 * Checks a ticket against the vocabulary of its own backlog: id prefix
 * (own, `deps` and `parent`), areas in `fields.areas`, phase declared in `phases`
 * and role present in `roster` (or `owner`).
 * Returns a list of problems, empty if the ticket is consistent.
 */
export function validateTicketAgainstConfig(
  fm: TicketConfigValidationTarget,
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
        `area "${area}" is not declared in fields.areas (${config.fields.areas.join(', ')}).`,
      );
    }
  }

  const validRoles = new Set<string>([...Object.keys(config.roster), 'owner']);
  if (!validRoles.has(fm.role)) {
    problems.push(
      `role "${fm.role}" is not declared in the roster (${[...validRoles].join(', ')}).`,
    );
  }

  if (fm.phase !== null && !config.phases.some((p) => p.id === fm.phase)) {
    problems.push(
      `phase ${fm.phase} does not exist in the configuration (phases: ${config.phases.map((p) => p.id).join(', ')}).`,
    );
  }

  return problems;
}

/**
 * Throws `VALIDATION_ERROR` if the ticket does not fit the configuration of its backlog.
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
