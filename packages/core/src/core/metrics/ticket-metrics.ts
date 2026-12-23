import type { TicketFrontmatter } from '../../domain/index.ts';
import type { TicketMetrics } from './types.ts';

interface Move {
  at: number;
  from: string | undefined;
  to: string | undefined;
}

function moves(ticket: TicketFrontmatter): Move[] {
  const result: Move[] = [];
  for (const entry of ticket.history) {
    if (entry.action !== 'move') continue;
    const at = Date.parse(entry.at);
    if (Number.isNaN(at)) continue;
    const { from, to } = entry as { from?: string; to?: string };
    result.push({ at, from, to });
  }
  return result;
}

function lastTo(list: readonly Move[], status: string): number | null {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (list[i]?.to === status) return list[i]?.at ?? null;
  }
  return null;
}

function firstTo(list: readonly Move[], status: string): number | null {
  return list.find((move) => move.to === status)?.at ?? null;
}

function blockedTime(list: readonly Move[], stillBlocked: boolean, nowMs: number): number {
  let total = 0;
  let since: number | null = null;
  for (const move of list) {
    if (move.to === 'blocked' && since === null) {
      since = move.at;
    } else if (move.from === 'blocked' && since !== null) {
      total += move.at - since;
      since = null;
    }
  }
  if (since !== null && stillBlocked) {
    total += Math.max(0, nowMs - since);
  }
  return total;
}

/** Instant a ticket stopped being worked on: the last history entry, for discarded tickets. */
export function lastActivityMs(ticket: TicketFrontmatter): number {
  let last = Date.parse(ticket.created.at);
  for (const entry of ticket.history) {
    const at = Date.parse(entry.at);
    if (!Number.isNaN(at) && at > last) last = at;
  }
  return last;
}

export function measureTicket(ticket: TicketFrontmatter, nowMs: number): TicketMetrics {
  const list = moves(ticket);
  const createdMs = Date.parse(ticket.created.at);
  const doneMs = ticket.status === 'done' ? lastTo(list, 'done') : null;
  const startMs = firstTo(list, 'in-progress');
  return {
    id: ticket.id,
    status: ticket.status,
    role: ticket.role,
    epic: ticket.epic ?? null,
    phase: ticket.phase,
    size: ticket.size,
    type: ticket.type,
    leadTimeMs: doneMs === null ? null : Math.max(0, doneMs - createdMs),
    cycleTimeMs: doneMs === null || startMs === null ? null : Math.max(0, doneMs - startMs),
    reviewRounds: list.filter((m) => m.from === 'in-review' && m.to === 'in-progress').length,
    planRejections: list.filter((m) => m.from === 'plan-review' && m.to === 'planning').length,
    blockedMs: blockedTime(list, ticket.status === 'blocked', nowMs),
    doneAt: doneMs === null ? null : new Date(doneMs).toISOString(),
  };
}
