import {
  TICKET_STATUSES,
  type ActorContext,
  type EpicFrontmatter,
  type EpicId,
  type TicketFrontmatter,
  type TicketStatus,
} from '../../domain/index.ts';
import { readAllEpics, readAllTickets, readEpic } from '../../infra/index.ts';
import type { EpicDetail, EpicListEntry, EpicProgress, ListEpicsFilter } from '../shared/index.ts';
import { assertCanManageEpics, assertValidEpicId } from './epic-mutations.ts';

/**
 * Computes the progress of an epic: tickets in `done` over tickets not `discarded`.
 */
export function computeEpicProgress(
  epicId: EpicId,
  tickets: readonly TicketFrontmatter[],
): EpicProgress {
  let done = 0;
  let total = 0;
  for (const ticket of tickets) {
    if (ticket.epic !== epicId || ticket.status === 'discarded') {
      continue;
    }
    total += 1;
    if (ticket.status === 'done') {
      done += 1;
    }
  }
  return { done, total };
}

export async function queryEpicsList(
  backlogDir: string,
  filter: ListEpicsFilter,
  resolveActor: (tickets: readonly TicketFrontmatter[]) => Promise<ActorContext>,
): Promise<EpicListEntry[]> {
  const [epics, tickets] = await Promise.all([
    readAllEpics(backlogDir),
    readAllTickets(backlogDir),
  ]);
  const ticketFms = tickets.map((t) => t.frontmatter);
  const actor = await resolveActor(ticketFms);
  assertCanManageEpics(actor);

  return epics
    .filter((e) => (filter.status !== undefined ? e.frontmatter.status === filter.status : true))
    .map((epic) => ({
      epic,
      progress: computeEpicProgress(epic.frontmatter.id, ticketFms),
    }));
}

export async function queryEpicDetail(
  backlogDir: string,
  id: EpicId,
  resolveActor: (tickets: readonly TicketFrontmatter[]) => Promise<ActorContext>,
): Promise<EpicDetail> {
  assertValidEpicId(id);
  const [epic, tickets] = await Promise.all([readEpic(backlogDir, id), readAllTickets(backlogDir)]);
  const ticketFms = tickets.map((t) => t.frontmatter);
  const actor = await resolveActor(ticketFms);
  assertCanManageEpics(actor);

  const epicTickets = ticketFms.filter((t) => t.epic === id);
  const ticketsByStatus = Object.fromEntries(
    TICKET_STATUSES.map((status) => [status, [] as TicketFrontmatter[]]),
  ) as Record<TicketStatus, TicketFrontmatter[]>;
  for (const ticket of epicTickets) {
    ticketsByStatus[ticket.status].push(ticket);
  }

  return {
    epic,
    progress: computeEpicProgress(id, ticketFms),
    tickets: epicTickets,
    ticketsByStatus,
  };
}

export async function resolveEpicSummary(
  backlogDir: string,
  id: EpicId,
): Promise<{ id: EpicId; title: string } | null> {
  try {
    const epic = await readEpic(backlogDir, id);
    return { id: epic.frontmatter.id, title: epic.frontmatter.title };
  } catch {
    return null;
  }
}

export type { EpicFrontmatter };
