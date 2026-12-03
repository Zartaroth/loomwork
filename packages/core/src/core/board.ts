import {
  TICKET_STATUSES,
  type TicketFrontmatter,
  type TicketPhase,
  type TicketStatus,
} from '../domain/types.ts';

export interface BoardColumn {
  status: TicketStatus;
  count: number;
  tickets: TicketFrontmatter[];
}

export interface BoardSummary {
  total: number;
  phase: TicketPhase | 'all';
  columns: BoardColumn[];
}

/**
 * Construye el resumen del tablero Kanban agrupado por las 8 columnas de §3.
 */
export function buildBoardSummary(
  tickets: readonly TicketFrontmatter[],
  phaseFilter?: TicketPhase | null,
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
        count: items.length,
        tickets: items,
      };
    }),
  };
}
