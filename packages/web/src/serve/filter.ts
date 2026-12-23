import { summarizeWip, type ActorContext } from '@loomwork/core';
import type { BacklogSnapshot, TicketCardDto } from '@loomwork/board-ui';
import type { Viewer, ViewerFilter } from './viewers.ts';

/** Actor the serve mode reports: nobody can act, the board only reads. */
export const SERVE_VIEWER_ACTOR: ActorContext = {
  role: 'worker',
  tier: null,
  actor: 'worker:viewer',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'Read-only viewer of the deployed board.',
};

function matches(card: TicketCardDto, filter: ViewerFilter): boolean {
  const fm = card.frontmatter;
  if (filter.kind === 'epics') {
    return fm.epic !== undefined && filter.values.includes(fm.epic);
  }
  return fm.area.some((area) => filter.values.includes(area));
}

/**
 * Turns the server snapshot into what one viewer may see: only the tickets of its filter, no
 * server paths, no write permission and no transition. The input is not modified.
 */
export function snapshotForViewer(snapshot: BacklogSnapshot, viewer: Viewer): BacklogSnapshot {
  const filter = viewer.filter;
  const tickets = (
    filter ? snapshot.tickets.filter((card) => matches(card, filter)) : snapshot.tickets
  ).map((card): TicketCardDto => ({
    ...card,
    allowedTransitions: [],
    permissions: { edit: false, comment: false, approve: false, reject: false },
    liveAgent: null,
    links: { ...card.links, worktreeWorkspaceId: null, workerTerminalId: null },
  }));

  let epics = snapshot.epics;
  if (filter && epics) {
    epics =
      filter.kind === 'epics'
        ? epics.filter((epic) => filter.values.includes(epic.id))
        : epics.filter((epic) => tickets.some((card) => card.frontmatter.epic === epic.id));
  }

  const scoped = filter !== null && snapshot.config !== null;
  return {
    ...snapshot,
    actor: SERVE_VIEWER_ACTOR,
    backlogDir: null,
    mainWorktreeDir: null,
    tickets,
    ...(epics ? { epics } : {}),
    ...(scoped && snapshot.config
      ? {
          wip: summarizeWip(
            tickets.map((card) => card.frontmatter),
            snapshot.config,
          ),
          checkIssuesCount: 0,
        }
      : {}),
  };
}
