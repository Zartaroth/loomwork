import { isTicketOwnedByActor } from '../domain/permissions.ts';
import type { ActorContext, TicketFrontmatter } from '../domain/types.ts';
import type { ListTicketsFilter } from './service-types.ts';

/**
 * Aplica los filtros de `list`. `actor` solo hace falta con `filter.mine`.
 */
export function filterTickets(
  tickets: readonly TicketFrontmatter[],
  filter: ListTicketsFilter,
  actor: ActorContext | null,
): TicketFrontmatter[] {
  return tickets.filter((ticket) => {
    if (filter.epic !== undefined && ticket.epic !== filter.epic) return false;
    if (filter.phase !== undefined && ticket.phase !== filter.phase) return false;
    if (filter.status !== undefined && ticket.status !== filter.status) return false;
    if (filter.agent !== undefined && ticket.agent !== filter.agent) return false;
    if (filter.area !== undefined && !ticket.area.includes(filter.area)) return false;
    if (filter.mine && actor) {
      return actor.role === 'worker'
        ? isTicketOwnedByActor(ticket, actor)
        : ticket.agent === actor.actor;
    }
    return true;
  });
}
