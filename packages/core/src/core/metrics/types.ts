import type { TicketId, TicketStatus } from '../../domain/index.ts';

/** Version of the JSON shape of {@link FlowMetrics}; bump it on any breaking change. */
export const FLOW_METRICS_VERSION = 1;

export const METRICS_GROUPS = ['role', 'epic', 'phase', 'size', 'type'] as const;
export type MetricsGroupBy = (typeof METRICS_GROUPS)[number];

export interface FlowMetricsOptions {
  /** Keeps tickets done (or, if not done, created) on or after this ISO date. */
  since?: string;
  /** Dimension the groups are built on. Default `role`. */
  group?: MetricsGroupBy;
  /** Clock used for time still running (a ticket blocked right now). Default: the current time. */
  now?: Date;
}

/** Flow numbers of one ticket. Durations are milliseconds; `null` when not measurable yet. */
export interface TicketMetrics {
  id: TicketId;
  status: TicketStatus;
  role: string;
  epic: string | null;
  phase: number | null;
  size: string;
  type: string;
  /** `created` → `done`. */
  leadTimeMs: number | null;
  /** First `in-progress` → `done`. */
  cycleTimeMs: number | null;
  /** Times the ticket went back from `in-review` to `in-progress` (`request-changes`). */
  reviewRounds: number;
  /** Times the plan went back from `plan-review` to `planning` (`plan-reject`). */
  planRejections: number;
  /** Time spent in `blocked`; a ticket still blocked counts until now. */
  blockedMs: number;
  /** ISO timestamp the ticket reached `done`, or `null`. */
  doneAt: string | null;
}

export interface DurationStats {
  count: number;
  medianMs: number | null;
  p85Ms: number | null;
}

export interface GroupMetrics {
  key: string;
  /** Tickets in the group, discarded ones excluded. */
  tickets: number;
  done: number;
  leadTime: DurationStats;
  cycleTime: DurationStats;
  /** `average` is over the done tickets of the group. */
  reviewRounds: { total: number; average: number };
  planRejections: number;
  blockedMs: number;
}

export interface ThroughputWeek {
  /** Monday (UTC) of the week, `YYYY-MM-DD`. */
  week: string;
  done: number;
}

export interface FlowMetrics {
  version: typeof FLOW_METRICS_VERSION;
  group: MetricsGroupBy;
  since: string | null;
  /** Discarded tickets: left out of every number above and counted apart. */
  discarded: number;
  totals: GroupMetrics;
  groups: GroupMetrics[];
  tickets: TicketMetrics[];
  throughput: ThroughputWeek[];
}
