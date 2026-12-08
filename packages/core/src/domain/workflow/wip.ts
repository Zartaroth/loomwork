import type { BacklogConfig } from '../config/index.ts';
import type { ActorContext, TicketId, TicketStatus } from '../shared/index.ts';
import type { TicketFrontmatter } from '../ticket/index.ts';

/**
 * WIP limits (§4.6), configured in the `wip` section of `loomwork.yaml`. Pure functions:
 * the service applies them on `start` (`ready → planning`); the board and `check` count them.
 */

export interface WipConfig {
  /** Maximum active tickets (planning, plan-review, in-progress) across the whole backlog. */
  maxActive: number;
  /** Maximum active tickets per assignee (dispatch, session, worktree or actor). */
  maxActivePerActor: number;
}

export const DEFAULT_WIP_CONFIG: Readonly<WipConfig> = Object.freeze({
  maxActive: 4,
  maxActivePerActor: 2,
});

/** Statuses that count towards WIP. */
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
 * Assignee key of a ticket for the per-actor limit: its dispatch, session or worktree;
 * if it has no assignee, the actor that last moved it to `planning`.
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
  /** Assignee key (only for `actor`). */
  actorKey?: string;
  /** Active tickets that take up the limit. */
  active: TicketId[];
}

function activeTickets<T extends Pick<TicketFrontmatter, 'id' | 'status'>>(
  tickets: Iterable<T>,
  excludeId?: TicketId,
): T[] {
  return [...tickets].filter((t) => t.id !== excludeId && WIP_ACTIVE_STATUSES.includes(t.status));
}

/**
 * Limits that `start` of `ticket` by `actor` would exceed. Empty list if it fits.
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
  /** Limits exceeded right now (by a `--force` or by a configuration change). */
  over: WipViolation[];
}

/**
 * Current WIP counters of the backlog, for the board and `check`.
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
