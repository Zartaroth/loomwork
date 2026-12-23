import fs from 'node:fs/promises';
import path from 'node:path';
import {
  BacklogError,
  PROPOSE_TYPES,
  assertTicketMatchesConfig,
  canActorPerformAction,
  parseTicket,
  serializeTicket,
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
import {
  formatTicketId,
  isPathInHead,
  readNextIdNumber,
  ticketRelativePath,
  unstagePaths,
  writeNextIdNumber,
  writeTicket,
} from '../../infra/index.ts';
import type {
  CommitAndPushFn,
  CreateTicketInput,
  LockedBacklogContext,
  MutationResult,
  ProposeTicketInput,
  ServiceRuntime,
} from '../shared/index.ts';
import { assertEpicAssignable } from './ticket-edit.ts';

const NEXT_ID_PATH = 'next-id';

interface TicketIdReservation {
  id: TicketId;
  number: number;
}

/**
 * Reads the provisional id of the next ticket without writing `next-id`: it is only consumed in
 * `commitNewTicket`, once the ticket is validated (LW-0026).
 */
async function reserveTicketId(ctx: LockedBacklogContext): Promise<TicketIdReservation> {
  const number = await readNextIdNumber(ctx.backlogDir);
  return { id: formatTicketId(number, ctx.config.project.ticketPrefix), number };
}

async function readFileOrNull(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

/**
 * Rejects the new ticket if its file already exists: `next-id` points to an existing ticket
 * (manual edit, bad merge, restored backup). `next-id` is not advanced on its own: the counter
 * is wrong and the Owner must review it (LW-0028).
 */
async function assertTicketFileIsFree(backlogDir: string, ticketPath: string): Promise<void> {
  if ((await readFileOrNull(path.join(backlogDir, ticketPath))) === null) {
    return;
  }
  throw new BacklogError(
    'ID_COLLISION',
    `The id assigned by next-id already exists: "${ticketPath}". To avoid overwriting it, nothing was created; check next-id with \`lw check\`.`,
  );
}

async function rollbackNewTicket(
  backlogDir: string,
  ticketPath: string,
  nextIdAbsPath: string,
  previousNextId: string | null,
): Promise<void> {
  try {
    await unstagePaths(backlogDir, [ticketPath, NEXT_ID_PATH]);
  } catch {
    // No HEAD or inaccessible index: there is nothing to remove from the index.
  }
  await fs.rm(path.join(backlogDir, ticketPath), { force: true });
  if (previousNextId === null) {
    await fs.rm(nextIdAbsPath, { force: true });
  } else {
    await fs.writeFile(nextIdAbsPath, previousNextId, 'utf8');
  }
}

/**
 * Validates the whole new ticket (schema and configuration) and only then writes the ticket
 * and `next-id` in a single commit. If the write or the commit fails, it leaves `next-id`, the
 * ticket and the index as they were, so the id is not burned.
 */
async function commitNewTicket(
  ctx: LockedBacklogContext,
  reservation: TicketIdReservation,
  ticket: Ticket,
  message: string,
  commitAndPush: CommitAndPushFn,
): Promise<MutationResult> {
  const { backlogDir } = ctx;
  const ticketPath = ticketRelativePath(reservation.id);
  parseTicket(serializeTicket(ticket), ticketPath);
  assertTicketMatchesConfig(ticket.frontmatter, ctx.config);

  await assertTicketFileIsFree(backlogDir, ticketPath);

  const nextIdAbsPath = path.join(backlogDir, NEXT_ID_PATH);
  const previousNextId = await readFileOrNull(nextIdAbsPath);
  try {
    await writeTicket(backlogDir, ticket);
    await writeNextIdNumber(backlogDir, reservation.number + 1);
    const gitRes = await commitAndPush(backlogDir, [ticketPath, NEXT_ID_PATH], message);
    return { ticket, ...gitRes };
  } catch (error) {
    if (!(await isPathInHead(backlogDir, ticketPath))) {
      await rollbackNewTicket(backlogDir, ticketPath, nextIdAbsPath, previousNextId);
    }
    throw error;
  }
}

function resolveDefaultTicketRole(config: LockedBacklogContext['config']): string {
  if ('builder' in config.roster) {
    return 'builder';
  }
  return Object.keys(config.roster).find((k) => k !== 'orchestrator') ?? 'orchestrator';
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
        `Dependency "${depId}" does not exist in the backlog.`,
      );
    }
  }
  if (input.parent && !byId.has(input.parent)) {
    throw new BacklogError(
      'TICKET_NOT_FOUND',
      `Parent ticket "${input.parent}" does not exist in the backlog.`,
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
      `Invalid type for propose: "${input.type}". Allowed: ${PROPOSE_TYPES.join(', ')}.`,
    );
  }

  const parentTicket = byId.get(input.parent);
  if (!parentTicket) {
    throw new BacklogError(
      'TICKET_NOT_FOUND',
      `Parent ticket "${input.parent}" does not exist in the backlog.`,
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
      ...(input.importedFrom !== undefined ? { importedFrom: { ...input.importedFrom } } : {}),
      created: { at: timestamp, by: actor.actor },
      history: [{ at: timestamp, by: actor.actor, action: 'propose', to: 'proposed' }],
    },
    sections,
    body: serializeTicketSections(sections),
  };
}

export async function executeCreateTicket(
  ctx: LockedBacklogContext,
  input: CreateTicketInput,
  commitAndPush: CommitAndPushFn,
): Promise<MutationResult> {
  const resolvedInput: CreateTicketInput =
    input.role === undefined ? { ...input, role: resolveDefaultTicketRole(ctx.config) } : input;
  const reservation = await reserveTicketId(ctx);
  const ticket = buildCreatedTicket(
    reservation.id,
    resolvedInput,
    ctx.actor,
    ctx.byId,
    ctx.timestamp,
    ctx.epicsById,
  );
  return commitNewTicket(
    ctx,
    reservation,
    ticket,
    `${reservation.id} create "${ticket.frontmatter.title}" [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

export async function executeProposeTicket(
  ctx: LockedBacklogContext,
  input: ProposeTicketInput,
  commitAndPush: CommitAndPushFn,
): Promise<MutationResult> {
  if (!PROPOSE_TYPES.includes(input.type)) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Invalid type for propose: "${input.type}". Allowed: ${PROPOSE_TYPES.join(', ')}.`,
    );
  }
  const resolvedInput: ProposeTicketInput =
    input.role === undefined ? { ...input, role: resolveDefaultTicketRole(ctx.config) } : input;
  const reservation = await reserveTicketId(ctx);
  const ticket = buildProposedTicket(
    reservation.id,
    resolvedInput,
    ctx.actor,
    ctx.byId,
    ctx.timestamp,
    ctx.epicsById,
  );
  return commitNewTicket(
    ctx,
    reservation,
    ticket,
    `${reservation.id} propose from ${input.parent} [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

export function createTicket(
  rt: ServiceRuntime,
  input: CreateTicketInput,
): Promise<MutationResult> {
  return rt.withLockedBacklog('create', (ctx) => executeCreateTicket(ctx, input, rt.commitFn));
}

export function proposeTicket(
  rt: ServiceRuntime,
  input: ProposeTicketInput,
): Promise<MutationResult> {
  return rt.withLockedBacklog('propose', (ctx) => executeProposeTicket(ctx, input, rt.commitFn));
}
