import {
  canActorPerformAction,
  evaluateTransition,
  isTicketOwnedByActor,
} from '../domain/permissions.ts';
import { BacklogError } from '../domain/errors.ts';
import {
  parsePlanTasks,
  serializeTicketSections,
  unwrapLeadingSectionHeading,
} from '../domain/sections.ts';
import {
  PROPOSE_TYPES,
  type ActorContext,
  type EpicFrontmatter,
  type EpicId,
  type Ticket,
  type TicketFrontmatter,
  type TicketId,
  type TicketSections,
  type TicketStatus,
} from '../domain/types.ts';
import type {
  CreateTicketInput,
  EditTicketInput,
  MoveTicketOptions,
  ProposeTicketInput,
} from './service-types.ts';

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

function assertEpicAssignable(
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
    throw new BacklogError('EPIC_NOT_FOUND', `No existe la épica ${epicId} en el backlog.`);
  }
  if (epic.status !== 'open') {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `No se puede asignar un ticket a la épica ${epicId} porque está en estado "${epic.status}".`,
    );
  }
}

export function buildCreatedTicket(
  id: TicketId,
  input: CreateTicketInput,
  actor: ActorContext,
  byId: ReadonlyMap<TicketId, TicketFrontmatter>,
  timestamp: string,
  epicsById: ReadonlyMap<EpicId, EpicFrontmatter> = new Map(),
): Ticket {
  const perm = canActorPerformAction('create', actor);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }
  if (input.epic !== undefined) {
    assertEpicAssignable(input.epic, actor, epicsById);
  }

  const deps = [...new Set(input.deps ?? [])];
  for (const depId of deps) {
    if (!byId.has(depId)) {
      throw new BacklogError(
        'TICKET_NOT_FOUND',
        `La dependencia "${depId}" no existe en el backlog.`,
      );
    }
  }
  if (input.parent && !byId.has(input.parent)) {
    throw new BacklogError(
      'TICKET_NOT_FOUND',
      `El ticket parent "${input.parent}" no existe en el backlog.`,
    );
  }

  const sections: TicketSections = {
    spec: unwrapLeadingSectionHeading(input.spec ?? input.body ?? '', 'spec'),
    plan: '',
    log: '',
    report: '',
  };

  return {
    frontmatter: {
      id,
      ...(input.epic !== undefined ? { epic: input.epic } : {}),
      title: input.title.trim(),
      type: input.type,
      phase: input.phase ?? null,
      area: [...(input.area ?? [])],
      ...(input.critical !== undefined ? { critical: input.critical } : {}),
      role: input.role ?? 'builder',
      size: input.size ?? 'M',
      priority: input.priority ?? 'media',
      status: 'backlog',
      deps,
      parent: input.parent ?? null,
      assignee: null,
      branch: input.branch ?? null,
      pr: null,
      github: null,
      created: { at: timestamp, by: actor.actor },
      history: [{ at: timestamp, by: actor.actor, action: 'create', to: 'backlog' }],
    },
    sections,
    body: serializeTicketSections(sections),
  };
}

export function buildProposedTicket(
  id: TicketId,
  input: ProposeTicketInput,
  actor: ActorContext,
  byId: ReadonlyMap<TicketId, TicketFrontmatter>,
  timestamp: string,
  epicsById: ReadonlyMap<EpicId, EpicFrontmatter> = new Map(),
): Ticket {
  if (!PROPOSE_TYPES.includes(input.type)) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Tipo inválido para propose: "${input.type}". Permitidos: ${PROPOSE_TYPES.join(', ')}.`,
    );
  }

  const parentTicket = byId.get(input.parent);
  if (!parentTicket) {
    throw new BacklogError(
      'TICKET_NOT_FOUND',
      `El ticket parent "${input.parent}" no existe en el backlog.`,
    );
  }

  const perm = canActorPerformAction('propose', actor, parentTicket);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }

  if (input.epic !== undefined) {
    const epicPerm = canActorPerformAction('ticket-epic', actor);
    if (!epicPerm.allowed) {
      throw new BacklogError('PERMISSION_DENIED', epicPerm.reason);
    }
    if (input.epic !== null) {
      assertEpicAssignable(input.epic, actor, epicsById);
    }
  }

  const effectiveEpic = input.epic !== undefined ? (input.epic ?? undefined) : parentTicket.epic;

  const sections: TicketSections = {
    spec: unwrapLeadingSectionHeading(input.spec ?? input.body ?? '', 'spec'),
    plan: '',
    log: '',
    report: '',
  };

  return {
    frontmatter: {
      id,
      ...(effectiveEpic !== undefined ? { epic: effectiveEpic } : {}),
      title: input.title.trim(),
      type: input.type,
      phase: input.phase !== undefined ? input.phase : parentTicket.phase,
      area: input.area ?? [...parentTicket.area],
      ...(input.critical !== undefined ? { critical: input.critical } : {}),
      role: input.role ?? 'builder',
      size: input.size ?? 'M',
      priority: input.priority ?? 'media',
      status: 'proposed',
      deps: [],
      parent: input.parent,
      assignee: null,
      branch: null,
      pr: null,
      github: null,
      created: { at: timestamp, by: actor.actor },
      history: [{ at: timestamp, by: actor.actor, action: 'propose', to: 'proposed' }],
    },
    sections,
    body: serializeTicketSections(sections),
  };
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
        throw new BacklogError('VALIDATION_ERROR', `${id} no puede depender de sí mismo.`);
      }
      const dep = byId.get(depId);
      if (!dep) {
        throw new BacklogError('TICKET_NOT_FOUND', `La dependencia "${depId}" no existe.`);
      }
      if (fm.status === 'ready' && dep.status !== 'done') {
        throw new BacklogError(
          'DEPENDENCY_NOT_MET',
          `${id} está en "ready" y la dependencia ${depId} está en "${dep.status}".`,
        );
      }
    }
    if (wouldCreateCycle(id, uniqueDeps, byId)) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Las dependencias indicadas crean un ciclo con ${id}.`,
      );
    }
    fm.deps = uniqueDeps;
  }

  if (patch.parent !== undefined) {
    if (patch.parent === id) {
      throw new BacklogError('VALIDATION_ERROR', `${id} no puede ser parent de sí mismo.`);
    }
    if (patch.parent !== null && !byId.has(patch.parent)) {
      throw new BacklogError('TICKET_NOT_FOUND', `El ticket parent "${patch.parent}" no existe.`);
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

export function applyTransitionToTicket(
  ticket: Ticket,
  toStatus: TicketStatus,
  actor: ActorContext,
  byId: ReadonlyMap<TicketId, TicketFrontmatter>,
  options: MoveTicketOptions,
  timestamp: string,
): { updated: Ticket; fromStatus: TicketStatus } {
  const fromStatus = ticket.frontmatter.status;
  const evaluation = evaluateTransition(ticket.frontmatter, toStatus, actor, {
    ticketsById: byId,
    reason: options.reason,
    pr: options.pr,
  });

  if (!evaluation.allowed) {
    const spec = evaluation.spec;
    if (!spec) {
      throw new BacklogError('INVALID_TRANSITION', evaluation.reason);
    }
    if (
      !spec.allowedRoles.includes(actor.role) ||
      (actor.role === 'worker' && !isTicketOwnedByActor(ticket.frontmatter, actor))
    ) {
      throw new BacklogError('PERMISSION_DENIED', evaluation.reason);
    }
    if (spec.requiresDepsDone && evaluation.reason.includes('dependencias')) {
      throw new BacklogError('DEPENDENCY_NOT_MET', evaluation.reason);
    }
    throw new BacklogError('VALIDATION_ERROR', evaluation.reason);
  }

  if (fromStatus === 'planning' && (toStatus === 'plan-review' || toStatus === 'in-progress')) {
    const parsedPlan = parsePlanTasks(ticket.sections.plan);
    if (parsedPlan.errors.length > 0) {
      throw new BacklogError('VALIDATION_ERROR', parsedPlan.errors.join(' '));
    }
    if (parsedPlan.tasks.length === 0) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `No se puede enviar el plan de ${ticket.frontmatter.id} porque la sección Plan no contiene tareas (- [ ] T1 ...).`,
      );
    }
  }

  if (toStatus === 'in-review' && ticket.sections.report.trim().length === 0) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `No se puede enviar a revisión ${ticket.frontmatter.id} porque la sección Report está vacía.`,
    );
  }

  const fm: TicketFrontmatter = {
    ...ticket.frontmatter,
    status: toStatus,
    pr: options.pr !== undefined ? options.pr : ticket.frontmatter.pr,
    branch: options.branch !== undefined ? options.branch : ticket.frontmatter.branch,
    assignee: evaluation.spec.clearsAssignee ? null : ticket.frontmatter.assignee,
    history: [
      ...ticket.frontmatter.history,
      {
        at: timestamp,
        by: actor.actor,
        action: 'move',
        from: fromStatus,
        to: toStatus,
        ...(options.reason ? { reason: options.reason.trim() } : {}),
        ...(options.pr !== undefined ? { pr: options.pr } : {}),
      },
    ],
  };

  return { updated: { frontmatter: fm, sections: ticket.sections, body: ticket.body }, fromStatus };
}

export function assertShortcutStatus(
  ticket: TicketFrontmatter,
  expected: TicketStatus,
  shortcut: string,
): void {
  if (ticket.status !== expected) {
    throw new BacklogError(
      'INVALID_TRANSITION',
      `El atajo "${shortcut}" exige que ${ticket.id} esté en estado "${expected}" (estado actual: "${ticket.status}").`,
    );
  }
}

export function resolvePlanSubmitTarget(ticket: TicketFrontmatter): TicketStatus {
  if (ticket.status !== 'planning') {
    throw new BacklogError(
      'INVALID_TRANSITION',
      `El atajo "plan-submit" exige que ${ticket.id} esté en estado "planning" (estado actual: "${ticket.status}").`,
    );
  }
  return ticket.size === 'L' || ticket.size === 'XL' ? 'plan-review' : 'in-progress';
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

export {
  applyCommentToTicket,
  applyLogToTicket,
  applyPlanToTicket,
  applyReportToTicket,
  applyTaskToTicket,
} from './section-mutations.ts';
