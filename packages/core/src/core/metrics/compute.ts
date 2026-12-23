import { BacklogError, type TicketFrontmatter } from '../../domain/index.ts';
import { durationStats, weekLabel, weekStart, WEEK_MS } from './stats.ts';
import { lastActivityMs, measureTicket } from './ticket-metrics.ts';
import {
  FLOW_METRICS_VERSION,
  type FlowMetrics,
  type FlowMetricsOptions,
  type GroupMetrics,
  type MetricsGroupBy,
  type ThroughputWeek,
  type TicketMetrics,
} from './types.ts';

function groupKey(ticket: TicketMetrics, by: MetricsGroupBy): string {
  switch (by) {
    case 'role':
      return ticket.role;
    case 'epic':
      return ticket.epic ?? 'none';
    case 'phase':
      return ticket.phase === null ? 'none' : String(ticket.phase);
    case 'size':
      return ticket.size;
    case 'type':
      return ticket.type;
  }
}

function numbers(values: readonly (number | null)[]): number[] {
  return values.filter((value): value is number => value !== null);
}

export function summarizeGroup(key: string, tickets: readonly TicketMetrics[]): GroupMetrics {
  const done = tickets.filter((t) => t.status === 'done');
  const rounds = done.reduce((sum, t) => sum + t.reviewRounds, 0);
  return {
    key,
    tickets: tickets.length,
    done: done.length,
    leadTime: durationStats(numbers(tickets.map((t) => t.leadTimeMs))),
    cycleTime: durationStats(numbers(tickets.map((t) => t.cycleTimeMs))),
    reviewRounds: { total: rounds, average: done.length === 0 ? 0 : rounds / done.length },
    planRejections: tickets.reduce((sum, t) => sum + t.planRejections, 0),
    blockedMs: tickets.reduce((sum, t) => sum + t.blockedMs, 0),
  };
}

function throughputPerWeek(tickets: readonly TicketMetrics[]): ThroughputWeek[] {
  const counts = new Map<number, number>();
  for (const ticket of tickets) {
    if (ticket.doneAt === null) continue;
    const week = weekStart(Date.parse(ticket.doneAt));
    counts.set(week, (counts.get(week) ?? 0) + 1);
  }
  if (counts.size === 0) return [];
  const weeks = [...counts.keys()];
  const first = Math.min(...weeks);
  const last = Math.max(...weeks);
  const result: ThroughputWeek[] = [];
  for (let week = first; week <= last; week += WEEK_MS) {
    result.push({ week: weekLabel(week), done: counts.get(week) ?? 0 });
  }
  return result;
}

function parseSince(since: string | undefined): number | null {
  if (since === undefined) return null;
  const ms = Date.parse(since);
  if (Number.isNaN(ms)) {
    throw new BacklogError('VALIDATION_ERROR', `Invalid --since date "${since}". Use YYYY-MM-DD.`);
  }
  return ms;
}

/**
 * Flow metrics from the history of the tickets (SDD 04 §4.8). Pure: no I/O, the same tickets and
 * options always give the same result. Discarded tickets are left out of the numbers and counted
 * apart. `since` keeps the tickets done on or after it (or created on or after it when not done).
 */
export function computeFlowMetrics(
  tickets: readonly TicketFrontmatter[],
  options: FlowMetricsOptions = {},
): FlowMetrics {
  const by = options.group ?? 'role';
  const sinceMs = parseSince(options.since);
  const nowMs = (options.now ?? new Date()).getTime();

  const measured: TicketMetrics[] = [];
  let discarded = 0;
  for (const ticket of [...tickets].sort((a, b) => a.id.localeCompare(b.id))) {
    const item = measureTicket(ticket, nowMs);
    const reference =
      ticket.status === 'discarded'
        ? lastActivityMs(ticket)
        : item.doneAt === null
          ? Date.parse(ticket.created.at)
          : Date.parse(item.doneAt);
    if (sinceMs !== null && reference < sinceMs) continue;
    if (ticket.status === 'discarded') {
      discarded += 1;
    } else {
      measured.push(item);
    }
  }

  const grouped = new Map<string, TicketMetrics[]>();
  for (const item of measured) {
    const key = groupKey(item, by);
    grouped.set(key, [...(grouped.get(key) ?? []), item]);
  }
  const groups = [...grouped.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
    .map(([key, items]) => summarizeGroup(key, items));

  return {
    version: FLOW_METRICS_VERSION,
    group: by,
    since: sinceMs === null ? null : new Date(sinceMs).toISOString(),
    discarded,
    totals: summarizeGroup('all', measured),
    groups,
    tickets: measured,
    throughput: throughputPerWeek(measured),
  };
}
