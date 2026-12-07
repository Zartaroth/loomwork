import type {
  ActorContext,
  BacklogConfig,
  TicketFrontmatter,
  TicketId,
  TicketStatus,
} from './types.ts';

/**
 * Límites WIP (§4.6), configurados en la sección `wip` de `loomwork.yaml`. Funciones puras:
 * el servicio los aplica en `start` (`ready → planning`); el tablero y `check` los cuentan.
 */

export interface WipConfig {
  /** Máximo de tickets activos (planning, plan-review, in-progress) en todo el backlog. */
  maxActive: number;
  /** Máximo de tickets activos por asignado (dispatch, sesión, worktree o actor). */
  maxActivePerActor: number;
}

export const DEFAULT_WIP_CONFIG: Readonly<WipConfig> = Object.freeze({
  maxActive: 4,
  maxActivePerActor: 2,
});

/** Estados que cuentan para el WIP. */
export const WIP_ACTIVE_STATUSES: readonly TicketStatus[] = [
  'planning',
  'plan-review',
  'in-progress',
];

export function resolveWipConfig(config: Pick<BacklogConfig, 'wip'>): WipConfig {
  const wip = config.wip ?? {};
  return {
    maxActive: wip.maxActive ?? DEFAULT_WIP_CONFIG.maxActive,
    maxActivePerActor: wip.maxActivePerActor ?? DEFAULT_WIP_CONFIG.maxActivePerActor,
  };
}

/**
 * Clave de asignado de un ticket para el límite por actor: su dispatch, sesión o worktree;
 * si no tiene asignado, el actor que lo pasó a `planning` por última vez.
 */
export function wipActorKey(
  ticket: Pick<TicketFrontmatter, 'assignee' | 'history'>,
): string | null {
  const assignee = ticket.assignee;
  if (assignee?.dispatch) return `dispatch:${assignee.dispatch}`;
  if (assignee?.session) return `session:${assignee.session}`;
  if (assignee?.worktree) return `worktree:${assignee.worktree}`;
  for (let i = ticket.history.length - 1; i >= 0; i -= 1) {
    const entry = ticket.history[i];
    if (entry?.action === 'move' && entry.to === 'planning') {
      return `actor:${entry.by}`;
    }
  }
  return null;
}

export interface WipViolation {
  scope: 'total' | 'actor';
  limit: number;
  /** Clave de asignado (solo para `actor`). */
  actorKey?: string;
  /** Tickets activos que ocupan el límite. */
  active: TicketId[];
}

function activeTickets<T extends Pick<TicketFrontmatter, 'id' | 'status'>>(
  tickets: Iterable<T>,
  excludeId?: TicketId,
): T[] {
  return [...tickets].filter((t) => t.id !== excludeId && WIP_ACTIVE_STATUSES.includes(t.status));
}

/**
 * Límites que `start` de `ticket` por `actor` superaría. Lista vacía si cabe.
 */
export function evaluateWipForStart(
  ticket: TicketFrontmatter,
  actor: Pick<ActorContext, 'actor'>,
  ticketsById: ReadonlyMap<TicketId, TicketFrontmatter>,
  config: Pick<BacklogConfig, 'wip'>,
): WipViolation[] {
  const wip = resolveWipConfig(config);
  const active = activeTickets(ticketsById.values(), ticket.id);
  const violations: WipViolation[] = [];

  if (active.length + 1 > wip.maxActive) {
    violations.push({ scope: 'total', limit: wip.maxActive, active: active.map((t) => t.id) });
  }

  const key = wipActorKey(ticket) ?? `actor:${actor.actor}`;
  const sameActor = active.filter((t) => wipActorKey(t) === key);
  if (sameActor.length + 1 > wip.maxActivePerActor) {
    violations.push({
      scope: 'actor',
      limit: wip.maxActivePerActor,
      actorKey: key,
      active: sameActor.map((t) => t.id),
    });
  }
  return violations;
}

export function formatWipViolation(violation: WipViolation): string {
  const who = violation.scope === 'total' ? 'the whole backlog' : violation.actorKey;
  return `WIP limit ${violation.limit} for ${who}: ${violation.active.length} active (${violation.active.join(', ')}).`;
}

export interface WipSummary {
  active: number;
  maxActive: number;
  maxActivePerActor: number;
  perActor: Array<{ actorKey: string; tickets: TicketId[] }>;
  /** Límites superados ahora mismo (por un `--force` o por un cambio de configuración). */
  over: WipViolation[];
}

/**
 * Contadores WIP actuales del backlog, para el tablero y `check`.
 */
export function summarizeWip(
  tickets: Iterable<TicketFrontmatter>,
  config: Pick<BacklogConfig, 'wip'>,
): WipSummary {
  const wip = resolveWipConfig(config);
  const active = activeTickets(tickets);
  const byActor = new Map<string, TicketId[]>();
  for (const t of active) {
    const key = wipActorKey(t);
    if (key === null) continue;
    byActor.set(key, [...(byActor.get(key) ?? []), t.id]);
  }
  const perActor = [...byActor].map(([actorKey, ids]) => ({ actorKey, tickets: ids }));
  const over: WipViolation[] = [];
  if (active.length > wip.maxActive) {
    over.push({ scope: 'total', limit: wip.maxActive, active: active.map((t) => t.id) });
  }
  for (const entry of perActor) {
    if (entry.tickets.length > wip.maxActivePerActor) {
      over.push({
        scope: 'actor',
        limit: wip.maxActivePerActor,
        actorKey: entry.actorKey,
        active: entry.tickets,
      });
    }
  }
  return {
    active: active.length,
    maxActive: wip.maxActive,
    maxActivePerActor: wip.maxActivePerActor,
    perActor,
    over,
  };
}
