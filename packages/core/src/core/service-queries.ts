import { existsSync } from 'node:fs';
import { getAllowedTransitions, type AllowedTransitionOption } from '../domain/permissions.ts';
import { BacklogError } from '../domain/errors.ts';
import type { ActorContext, TicketFrontmatter, TicketId, TicketPhase } from '../domain/types.ts';
import type { ActorResolutionPort } from '../infra/actor.ts';
import { readAllTickets, readBacklogConfig } from '../infra/storage.ts';
import { buildBoardSummary, type BoardSummary } from './board.ts';
import { filterTickets } from './list-filter.ts';
import type { ListTicketsFilter } from './service-types.ts';

export async function resolveServiceWhoami(
  backlogDir: string,
  actorOverride: ActorContext | undefined,
  actorResolver: ActorResolutionPort,
): Promise<ActorContext> {
  if (actorOverride) {
    return actorOverride;
  }
  const tickets = existsSync(backlogDir) ? await readAllTickets(backlogDir).catch(() => []) : [];
  return actorResolver.resolveActor(tickets.map((t) => t.frontmatter));
}

export async function queryFilteredTickets(
  backlogDir: string,
  filter: ListTicketsFilter,
  resolveActor: (tickets: readonly TicketFrontmatter[]) => Promise<ActorContext>,
): Promise<TicketFrontmatter[]> {
  const tickets = (await readAllTickets(backlogDir)).map((t) => t.frontmatter);
  const actor = filter.mine ? await resolveActor(tickets) : null;
  return filterTickets(tickets, filter, actor);
}

export async function queryBoardSummary(
  backlogDir: string,
  phaseFilter?: TicketPhase,
): Promise<BoardSummary> {
  const [config, tickets] = await Promise.all([
    readBacklogConfig(backlogDir),
    readAllTickets(backlogDir),
  ]);
  return buildBoardSummary(
    tickets.map((t) => t.frontmatter),
    phaseFilter,
    config,
  );
}

export async function queryAllowedTransitions(
  backlogDir: string,
  id: TicketId,
  resolveActor: (tickets: readonly TicketFrontmatter[]) => Promise<ActorContext>,
): Promise<readonly AllowedTransitionOption[]> {
  const allTickets = await readAllTickets(backlogDir);
  const map = new Map(allTickets.map((t) => [t.frontmatter.id, t.frontmatter]));
  const ticket = map.get(id);
  if (!ticket) {
    throw new BacklogError('TICKET_NOT_FOUND', `No existe el ticket ${id} en el backlog.`);
  }
  const actor = await resolveActor([...map.values()]);
  return getAllowedTransitions(ticket, actor, map);
}
