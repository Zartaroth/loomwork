import {
  BacklogError,
  assertTicketMatchesConfig,
  canActorPerformAction,
  serializeTicketSections,
  unwrapLeadingSectionHeading,
  type ActorContext,
  type EpicFrontmatter,
  type EpicId,
  type Ticket,
  type TicketFrontmatter,
  type TicketId,
  type TicketSections,
} from '../../domain/index.ts';
import { resolveDispatchAssignment, type OrcaCliPort } from '../../infra/index.ts';
import {
  saveAndCommitTicketOp,
  type CommitAndPushFn,
  type EditTicketInput,
  type LockedBacklogContext,
  type MutationResult,
  type ServiceRuntime,
} from '../shared/index.ts';

function wouldCreateCycle(
  ticketId: TicketId,
  newDeps: readonly TicketId[],
  ticketsById: ReadonlyMap<TicketId, TicketFrontmatter>,
): boolean {
  const visited = new Set<TicketId>();
  const queue = [...newDeps];
  while (queue.length > 0) {
    const depId = queue.shift();
    if (!depId) {
      continue;
    }
    if (depId === ticketId) {
      return true;
    }
    if (visited.has(depId)) {
      continue;
    }
    visited.add(depId);
    const dep = ticketsById.get(depId);
    if (dep) {
      queue.push(...dep.deps);
    }
  }
  return false;
}

export function assertEpicAssignable(
  epicId: EpicId,
  actor: ActorContext,
  epicsById: ReadonlyMap<EpicId, EpicFrontmatter>,
): void {
  const perm = canActorPerformAction('ticket-epic', actor);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }
  const epic = epicsById.get(epicId);
  if (!epic) {
    throw new BacklogError('EPIC_NOT_FOUND', `Epic ${epicId} does not exist in the backlog.`);
  }
  if (epic.status !== 'open') {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Cannot assign a ticket to epic ${epicId} because it is in status "${epic.status}".`,
    );
  }
}

export function applyEditToTicket(
  ticket: Ticket,
  patch: EditTicketInput,
  actor: ActorContext,
  byId: ReadonlyMap<TicketId, TicketFrontmatter>,
  timestamp: string,
  epicsById: ReadonlyMap<EpicId, EpicFrontmatter> = new Map(),
): Ticket {
  const perm = canActorPerformAction('edit', actor);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }

  const id = ticket.frontmatter.id;
  const fm = { ...ticket.frontmatter };

  if (patch.epic !== undefined) {
    const epicPerm = canActorPerformAction('ticket-epic', actor);
    if (!epicPerm.allowed) {
      throw new BacklogError('PERMISSION_DENIED', epicPerm.reason);
    }
    if (patch.epic === null) {
      delete fm.epic;
    } else {
      assertEpicAssignable(patch.epic, actor, epicsById);
      fm.epic = patch.epic;
    }
  }

  if (patch.deps !== undefined) {
    const uniqueDeps = [...new Set(patch.deps)];
    for (const depId of uniqueDeps) {
      if (depId === id) {
        throw new BacklogError('VALIDATION_ERROR', `${id} cannot depend on itself.`);
      }
      const dep = byId.get(depId);
      if (!dep) {
        throw new BacklogError('TICKET_NOT_FOUND', `Dependency "${depId}" does not exist.`);
      }
      if (fm.status === 'ready' && dep.status !== 'done') {
        throw new BacklogError(
          'DEPENDENCY_NOT_MET',
          `${id} is in "ready" and its dependency ${depId} is in "${dep.status}".`,
        );
      }
    }
    if (wouldCreateCycle(id, uniqueDeps, byId)) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `The given dependencies create a cycle with ${id}.`,
      );
    }
    fm.deps = uniqueDeps;
  }

  if (patch.parent !== undefined) {
    if (patch.parent === id) {
      throw new BacklogError('VALIDATION_ERROR', `${id} cannot be its own parent.`);
    }
    if (patch.parent !== null && !byId.has(patch.parent)) {
      throw new BacklogError('TICKET_NOT_FOUND', `Parent ticket "${patch.parent}" does not exist.`);
    }
    fm.parent = patch.parent;
  }

  if (patch.title !== undefined) fm.title = patch.title.trim();
  if (patch.type !== undefined) fm.type = patch.type;
  if (patch.phase !== undefined) fm.phase = patch.phase;
  if (patch.area !== undefined) fm.area = [...patch.area];
  if (patch.critical === null) delete fm.critical;
  else if (patch.critical !== undefined) fm.critical = patch.critical;
  if (patch.role !== undefined) fm.role = patch.role;
  if (patch.size !== undefined) fm.size = patch.size;
  if (patch.priority !== undefined) fm.priority = patch.priority;
  if (patch.branch !== undefined) fm.branch = patch.branch;
  if (patch.pr !== undefined) fm.pr = patch.pr;

  const nextSpecInput = patch.spec ?? patch.body;
  const sections: TicketSections = {
    ...ticket.sections,
    ...(nextSpecInput !== undefined
      ? { spec: unwrapLeadingSectionHeading(nextSpecInput, 'spec') }
      : {}),
  };

  fm.history = [...fm.history, { at: timestamp, by: actor.actor, action: 'edit' }];
  return {
    frontmatter: fm,
    sections,
    body: serializeTicketSections(sections),
  };
}

export function applyAssignToTicket(
  ticket: Ticket,
  dispatchId: string,
  sessionId: string | null,
  actor: ActorContext,
  timestamp: string,
  worktree?: string | null,
): Ticket {
  const perm = canActorPerformAction('assign', actor);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }
  const normalizedWorktree = worktree?.trim() ? worktree.trim() : null;
  return {
    frontmatter: {
      ...ticket.frontmatter,
      assignee: {
        dispatch: dispatchId,
        session: sessionId,
        ...(normalizedWorktree ? { worktree: normalizedWorktree } : {}),
      },
      history: [
        ...ticket.frontmatter.history,
        { at: timestamp, by: actor.actor, action: 'assign' },
      ],
    },
    sections: ticket.sections,
    body: ticket.body,
  };
}

export async function executeEditTicket(
  ticket: Ticket,
  ctx: LockedBacklogContext,
  patch: EditTicketInput,
  commitAndPush: CommitAndPushFn,
): Promise<MutationResult> {
  const updated = applyEditToTicket(
    ticket,
    patch,
    ctx.actor,
    ctx.byId,
    ctx.timestamp,
    ctx.epicsById,
  );
  if (patch.area !== undefined || patch.phase !== undefined || patch.role !== undefined) {
    assertTicketMatchesConfig(updated.frontmatter, ctx.config);
  }
  return saveAndCommitTicketOp(
    ctx.backlogDir,
    updated,
    `${ticket.frontmatter.id} edit ticket [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

export async function executeAssignTicket(
  ticket: Ticket,
  ctx: LockedBacklogContext,
  orca: OrcaCliPort,
  dispatchId: string,
  explicitSessionId: string | null | undefined,
  explicitWorktree: string | null | undefined,
  commitAndPush: CommitAndPushFn,
): Promise<MutationResult> {
  const assignment = await resolveDispatchAssignment(orca, dispatchId, {
    sessionId: explicitSessionId,
    worktree: explicitWorktree,
  });
  const updated = applyAssignToTicket(
    ticket,
    dispatchId,
    assignment.sessionId,
    ctx.actor,
    ctx.timestamp,
    assignment.worktree,
  );
  return saveAndCommitTicketOp(
    ctx.backlogDir,
    updated,
    `${ticket.frontmatter.id} assign ${dispatchId} [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

export function editTicket(
  rt: ServiceRuntime,
  id: TicketId,
  patch: EditTicketInput,
): Promise<MutationResult> {
  return rt.mutateTicket('edit', id, (ticket, ctx) =>
    executeEditTicket(ticket, ctx, patch, rt.commitFn),
  );
}

export function assignTicket(
  rt: ServiceRuntime,
  id: TicketId,
  dispatchId: string,
  explicitSessionId?: string | null,
  explicitWorktree?: string | null,
): Promise<MutationResult> {
  return rt.mutateTicket('assign', id, (ticket, ctx) =>
    executeAssignTicket(
      ticket,
      ctx,
      rt.orca,
      dispatchId,
      explicitSessionId,
      explicitWorktree,
      rt.commitFn,
    ),
  );
}
