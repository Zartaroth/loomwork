import { summarizeWip, type WipSummary } from '../domain/wip.ts';
import { getStatusColumnLabel } from '../domain/status-labels.ts';
import {
  TICKET_STATUSES,
  type BacklogConfig,
  type TicketFrontmatter,
  type TicketPhase,
  type TicketStatus,
} from '../domain/types.ts';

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
  /** Contadores WIP de todo el backlog (§4.6), sin filtrar por fase. */
  wip: WipSummary;
}

/**
 * Construye el resumen del tablero Kanban agrupado por las 10 columnas de §4.3.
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
