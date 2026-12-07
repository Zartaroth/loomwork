import { normalizeMarkdownBody } from '../domain/codec.ts';
import { BacklogError } from '../domain/errors.ts';
import { canActorPerformAction } from '../domain/permissions.ts';
import { EPIC_ID_REGEX } from '../domain/schema.ts';
import {
  TICKET_STATUSES,
  type ActorContext,
  type BacklogConfig,
  type Epic,
  type EpicFrontmatter,
  type EpicId,
  type TicketFrontmatter,
  type TicketPhase,
  type TicketStatus,
} from '../domain/types.ts';
import { epicRelativePath, readAllEpics, readEpic, writeEpic } from '../infra/epic-storage.ts';
import { allocateNextEpicId } from '../infra/id-allocator.ts';
import { readAllTickets } from '../infra/storage.ts';
import type { CommitAndPushFn } from './service-ops.ts';
import type {
  CreateEpicInput,
  EditEpicInput,
  EpicDetail,
  EpicListEntry,
  EpicMutationResult,
  EpicProgress,
  ListEpicsFilter,
  LockedBacklogContext,
} from './service-types.ts';

function assertCanManageEpics(actor: ActorContext): void {
  const perm = canActorPerformAction('epic', actor);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }
}

export function assertValidEpicId(id: string): asserts id is EpicId {
  if (!EPIC_ID_REGEX.test(id)) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Identificador de épica inválido "${id}". Debe tener el formato EPIC-<nn> (p. ej. EPIC-01).`,
    );
  }
}

function assertValidEpicPhase(phase: TicketPhase | undefined, config: BacklogConfig): void {
  if (phase !== undefined && phase !== null && !config.phases.some((p) => p.id === phase)) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `La fase ${phase} no existe en la configuración (fases: ${config.phases.map((p) => p.id).join(', ')}).`,
    );
  }
}

/**
 * Calcula el progreso de una épica: tickets en `done` sobre tickets no `discarded`.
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

async function saveAndCommitEpicOp(
  backlogDir: string,
  epic: Epic,
  message: string,
  commitAndPush: CommitAndPushFn,
): Promise<EpicMutationResult> {
  await writeEpic(backlogDir, epic);
  const gitRes = await commitAndPush(backlogDir, [epicRelativePath(epic.frontmatter.id)], message);
  return { epic, ...gitRes };
}

export async function executeCreateEpic(
  ctx: LockedBacklogContext,
  input: CreateEpicInput,
  commitAndPush: CommitAndPushFn,
): Promise<EpicMutationResult> {
  assertCanManageEpics(ctx.actor);
  const title = input.title.trim();
  if (title.length === 0) {
    throw new BacklogError('VALIDATION_ERROR', 'El título de la épica no puede estar vacío.');
  }
  assertValidEpicPhase(input.phase, ctx.config);

  const sdd =
    input.sdd !== undefined && input.sdd !== null && input.sdd.trim().length > 0
      ? input.sdd.trim()
      : undefined;

  const id = await allocateNextEpicId(ctx.backlogDir);
  const epic: Epic = {
    frontmatter: {
      id,
      title,
      ...(input.phase !== undefined && input.phase !== null ? { phase: input.phase } : {}),
      ...(sdd !== undefined ? { sdd } : {}),
      status: 'open',
      created: { at: ctx.timestamp, by: ctx.actor.actor },
      history: [{ at: ctx.timestamp, by: ctx.actor.actor, action: 'create', to: 'open' }],
    },
    body: normalizeMarkdownBody(input.body ?? ''),
  };

  return saveAndCommitEpicOp(
    ctx.backlogDir,
    epic,
    `${id} crear épica "${title}" [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

export async function executeEditEpic(
  epic: Epic,
  ctx: LockedBacklogContext,
  patch: EditEpicInput,
  commitAndPush: CommitAndPushFn,
): Promise<EpicMutationResult> {
  assertCanManageEpics(ctx.actor);
  const fm: EpicFrontmatter = { ...epic.frontmatter };

  if (patch.title !== undefined) {
    const title = patch.title.trim();
    if (title.length === 0) {
      throw new BacklogError('VALIDATION_ERROR', 'El título de la épica no puede estar vacío.');
    }
    fm.title = title;
  }

  if (patch.phase !== undefined) {
    assertValidEpicPhase(patch.phase, ctx.config);
    if (patch.phase === null) {
      delete fm.phase;
    } else {
      fm.phase = patch.phase;
    }
  }

  if (patch.sdd !== undefined) {
    if (patch.sdd === null || patch.sdd.trim().length === 0) {
      delete fm.sdd;
    } else {
      fm.sdd = patch.sdd.trim();
    }
  }

  const body = patch.body !== undefined ? normalizeMarkdownBody(patch.body) : epic.body;
  fm.history = [...fm.history, { at: ctx.timestamp, by: ctx.actor.actor, action: 'edit' }];

  return saveAndCommitEpicOp(
    ctx.backlogDir,
    { frontmatter: fm, body },
    `${fm.id} editar épica [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

export async function executeCloseEpic(
  epic: Epic,
  ctx: LockedBacklogContext,
  commitAndPush: CommitAndPushFn,
): Promise<EpicMutationResult> {
  assertCanManageEpics(ctx.actor);
  const id = epic.frontmatter.id;
  if (epic.frontmatter.status !== 'open') {
    throw new BacklogError(
      'INVALID_TRANSITION',
      `Solo se puede cerrar una épica en estado "open" (${id} está en "${epic.frontmatter.status}").`,
    );
  }

  const blocking = [...ctx.byId.values()].filter(
    (t) => t.epic === id && t.status !== 'done' && t.status !== 'discarded',
  );
  if (blocking.length > 0) {
    throw new BacklogError(
      'INVALID_TRANSITION',
      `No se puede cerrar la épica ${id} mientras tenga tickets sin terminar o descartar: ${blocking.map((t) => `${t.id} (${t.status})`).join(', ')}.`,
    );
  }

  const updated: Epic = {
    frontmatter: {
      ...epic.frontmatter,
      status: 'closed',
      history: [
        ...epic.frontmatter.history,
        { at: ctx.timestamp, by: ctx.actor.actor, action: 'close', from: 'open', to: 'closed' },
      ],
    },
    body: epic.body,
  };

  return saveAndCommitEpicOp(
    ctx.backlogDir,
    updated,
    `${id} cerrar épica [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

export async function executeDiscardEpic(
  epic: Epic,
  ctx: LockedBacklogContext,
  reason: string,
  commitAndPush: CommitAndPushFn,
): Promise<EpicMutationResult> {
  assertCanManageEpics(ctx.actor);
  const id = epic.frontmatter.id;
  const trimmedReason = reason.trim();
  if (trimmedReason.length === 0) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      'Descartar una épica requiere indicar un motivo (--reason).',
    );
  }
  if (epic.frontmatter.status === 'discarded') {
    throw new BacklogError('INVALID_TRANSITION', `La épica ${id} ya está descartada.`);
  }

  const blocking = [...ctx.byId.values()].filter((t) => t.epic === id && t.status !== 'discarded');
  if (blocking.length > 0) {
    throw new BacklogError(
      'INVALID_TRANSITION',
      `No se puede descartar la épica ${id} mientras tenga tickets no descartados: ${blocking.map((t) => `${t.id} (${t.status})`).join(', ')}.`,
    );
  }

  const from = epic.frontmatter.status;
  const updated: Epic = {
    frontmatter: {
      ...epic.frontmatter,
      status: 'discarded',
      history: [
        ...epic.frontmatter.history,
        {
          at: ctx.timestamp,
          by: ctx.actor.actor,
          action: 'discard',
          from,
          to: 'discarded',
          reason: trimmedReason,
        },
      ],
    },
    body: epic.body,
  };

  return saveAndCommitEpicOp(
    ctx.backlogDir,
    updated,
    `${id} descartar épica [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

export async function executeReopenEpic(
  epic: Epic,
  ctx: LockedBacklogContext,
  reason: string | undefined,
  commitAndPush: CommitAndPushFn,
): Promise<EpicMutationResult> {
  assertCanManageEpics(ctx.actor);
  const id = epic.frontmatter.id;
  if (epic.frontmatter.status === 'open') {
    throw new BacklogError('INVALID_TRANSITION', `La épica ${id} ya está abierta ("open").`);
  }

  const from = epic.frontmatter.status;
  const trimmedReason = reason?.trim();
  const updated: Epic = {
    frontmatter: {
      ...epic.frontmatter,
      status: 'open',
      history: [
        ...epic.frontmatter.history,
        {
          at: ctx.timestamp,
          by: ctx.actor.actor,
          action: 'reopen',
          from,
          to: 'open',
          ...(trimmedReason ? { reason: trimmedReason } : {}),
        },
      ],
    },
    body: epic.body,
  };

  return saveAndCommitEpicOp(
    ctx.backlogDir,
    updated,
    `${id} reabrir épica [${ctx.actor.actor}]`,
    commitAndPush,
  );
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
