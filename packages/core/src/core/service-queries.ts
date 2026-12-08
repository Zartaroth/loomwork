import { existsSync } from 'node:fs';
import { assertTicketIdMatchesPrefix } from '../domain/config-rules.ts';
import { getAllowedTransitions, type AllowedTransitionOption } from '../domain/permissions.ts';
import { BacklogError } from '../domain/errors.ts';
import { evaluateDefinitionOfReady, type DorReport } from '../domain/readiness.ts';
import type {
  ActorContext,
  Ticket,
  TicketFrontmatter,
  TicketId,
  TicketPhase,
} from '../domain/types.ts';
import type { ActorResolutionContext, ActorResolutionPort, OrcaCliPort } from '../infra/actor.ts';
import { OrcaActorResolver } from '../infra/actor.ts';
import type { GitPort } from '../infra/git.ts';
import { readAllTickets, readBacklogConfig, readTicket } from '../infra/storage.ts';
import * as worktree from '../infra/worktree.ts';
import { buildBoardSummary, type BoardSummary } from './board.ts';
import { filterTickets } from './list-filter.ts';
import type { CommitAndPushFn } from './service-ops.ts';
import type { ListTicketsFilter } from './service-types.ts';

export async function resolveActorWithLocations(
  tickets: readonly TicketFrontmatter[],
  actorOverride: ActorContext | undefined,
  actorResolver: ActorResolutionPort,
  resolveLocations: () => Promise<{
    backlogDir: string;
    currentWorktreeDir: string;
    mainWorktreeDir: string;
  }>,
  context?: ActorResolutionContext,
): Promise<ActorContext> {
  if (actorOverride) {
    return actorOverride;
  }
  if (context) {
    return actorResolver.resolveActor(tickets, context);
  }
  const locations = await resolveLocations().catch(() => null);
  const config = locations ? await readBacklogConfig(locations.backlogDir).catch(() => null) : null;
  return actorResolver.resolveActor(tickets, {
    currentWorktreeDir: locations?.currentWorktreeDir,
    mainWorktreeDir: locations?.mainWorktreeDir,
    roster: config?.roster ?? null,
  });
}

export async function resolveServiceWhoami(
  backlogDir: string,
  actorOverride: ActorContext | undefined,
  actorResolver: ActorResolutionPort,
  context?: ActorResolutionContext,
): Promise<ActorContext> {
  if (actorOverride) {
    return actorOverride;
  }
  const [tickets, config] = existsSync(backlogDir)
    ? await Promise.all([
        readAllTickets(backlogDir).catch(() => []),
        readBacklogConfig(backlogDir).catch(() => null),
      ])
    : [[], null];
  return actorResolver.resolveActor(
    tickets.map((t) => t.frontmatter),
    {
      ...context,
      roster: context?.roster ?? config?.roster ?? null,
    },
  );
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

export async function queryDorReport(backlogDir: string, id: TicketId): Promise<DorReport> {
  const [ticket, tickets, config] = await Promise.all([
    readTicket(backlogDir, id),
    readAllTickets(backlogDir),
    readBacklogConfig(backlogDir),
  ]);
  const byId = new Map(tickets.map((t) => [t.frontmatter.id, t.frontmatter]));
  return evaluateDefinitionOfReady(ticket.frontmatter, ticket.sections.spec, config, byId);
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
    throw new BacklogError('TICKET_NOT_FOUND', `Ticket ${id} does not exist in the backlog.`);
  }
  const actor = await resolveActor([...map.values()]);
  return getAllowedTransitions(ticket, actor, map);
}

export async function queryShowTicket(backlogDir: string, id: TicketId): Promise<Ticket> {
  assertTicketIdMatchesPrefix(id, (await readBacklogConfig(backlogDir)).project.ticketPrefix);
  return readTicket(backlogDir, id);
}

export function createServiceActorResolver(
  options: { actorResolver?: ActorResolutionPort; mainWorktreeDir?: string },
  env: NodeJS.ProcessEnv,
  cwd: string,
  orca: OrcaCliPort,
): ActorResolutionPort {
  return (
    options.actorResolver ??
    new OrcaActorResolver({ env, orca, cwd, mainWorktreeDir: options.mainWorktreeDir })
  );
}

export async function resolveServiceLocations(
  cwd: string,
  backlogDir?: string,
  mainWorktreeDir?: string,
): Promise<worktree.BacklogLocations> {
  if (backlogDir) {
    return { mainWorktreeDir: mainWorktreeDir ?? cwd, backlogDir, currentWorktreeDir: cwd };
  }
  return worktree.resolveBacklogLocations(cwd);
}

export function createCommitFn(git: GitPort, disablePush?: boolean): CommitAndPushFn {
  return async (backlogDir, paths, message) => {
    const commitResult = await git.commit({ backlogDir, paths, message });
    const pushResult = await git.triggerPush({ backlogDir, disablePush });
    return {
      commitSha: commitResult.sha,
      pushStarted: pushResult.started,
      retriedPendingPush: pushResult.retriedPending,
    };
  };
}
