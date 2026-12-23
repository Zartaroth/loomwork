import {
  TICKET_STATUSES,
  getStatusColumnLabel,
  summarizeWip,
  type BacklogConfig,
  type TicketFrontmatter,
  type TicketPhase,
  type TicketStatus,
  type WipSummary,
} from '../../domain/index.ts';

export interface BoardColumn {
  status: TicketStatus;
  label: string;
  count: number;
  tickets: TicketFrontmatter[];
}

export interface BoardSummary {
  total: number;
  phase: TicketPhase | 'all';
  columns: BoardColumn[];
  /** WIP counters for the whole backlog (§4.6), not filtered by phase. */
  wip: WipSummary;
}

/**
 * Builds the Kanban board summary grouped by the 10 columns of §4.3.
 */
export function buildBoardSummary(
  tickets: readonly TicketFrontmatter[],
  phaseFilter?: TicketPhase | null,
  config?: Pick<BacklogConfig, 'project' | 'statuses' | 'wip'> | null,
): BoardSummary {
  const filtered =
    phaseFilter === undefined ? tickets : tickets.filter((t) => t.phase === phaseFilter);

  const grouped = new Map<TicketStatus, TicketFrontmatter[]>(
    TICKET_STATUSES.map((status) => [status, []]),
  );

  for (const ticket of filtered) {
    grouped.get(ticket.status)?.push(ticket);
  }

  return {
    total: filtered.length,
    phase: phaseFilter === undefined ? 'all' : phaseFilter,
    columns: TICKET_STATUSES.map((status) => {
      const items = grouped.get(status) ?? [];
      return {
        status,
        label: getStatusColumnLabel(status, config),
        count: items.length,
        tickets: items,
      };
    }),
    wip: summarizeWip(tickets, config ?? {}),
  };
}
