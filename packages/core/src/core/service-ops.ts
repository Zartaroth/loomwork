import { assertTicketMatchesConfig } from '../domain/config-rules.ts';
import { BacklogError } from '../domain/errors.ts';
import {
  PROPOSE_TYPES,
  type ActorContext,
  type Ticket,
  type TicketFrontmatter,
  type TicketStatus,
} from '../domain/types.ts';
import { resolveDispatchSessionId, type OrcaCliPort } from '../infra/actor.ts';
import { readAllEpics } from '../infra/epic-storage.ts';
import { allocateNextTicketId } from '../infra/id-allocator.ts';
import { withBacklogLock, type LockOptions } from '../infra/lock.ts';
import {
  readAllTickets,
  readBacklogConfig,
  ticketRelativePath,
  writeTicket,
} from '../infra/storage.ts';
import {
  applyAssignToTicket,
  applyEditToTicket,
  applyTransitionToTicket,
  buildCreatedTicket,
  buildProposedTicket,
} from './mutations.ts';
import type {
  CreateTicketInput,
  EditTicketInput,
  LockedBacklogContext,
  MoveTicketOptions,
  MutationResult,
  ProposeTicketInput,
} from './service-types.ts';

export type CommitAndPushFn = (
  backlogDir: string,
  paths: readonly string[],
  message: string,
) => Promise<{ commitSha: string | null; pushStarted: boolean; retriedPendingPush: boolean }>;

export function runWithLockedBacklog<T>(
  backlogDir: string,
  owner: string,
  lockOptions: LockOptions | undefined,
  resolveActor: (tickets: readonly TicketFrontmatter[]) => Promise<ActorContext>,
  now: () => Date,
  fn: (ctx: LockedBacklogContext) => Promise<T>,
): Promise<T> {
  return withBacklogLock(
    backlogDir,
    async () => {
      const [allTickets, allEpics, config] = await Promise.all([
        readAllTickets(backlogDir),
        readAllEpics(backlogDir),
        readBacklogConfig(backlogDir),
      ]);
      const byId = new Map(allTickets.map((t) => [t.frontmatter.id, t.frontmatter]));
      const epicsById = new Map(allEpics.map((e) => [e.frontmatter.id, e.frontmatter]));
      const actor = await resolveActor([...byId.values()]);
      return fn({ backlogDir, byId, epicsById, config, actor, timestamp: now().toISOString() });
    },
    { ...lockOptions, owner },
  );
}

export async function saveAndCommitTicketOp(
  backlogDir: string,
  ticket: Ticket,
  message: string,
  commitAndPush: CommitAndPushFn,
  extraPaths: readonly string[] = [],
): Promise<MutationResult> {
  await writeTicket(backlogDir, ticket);
  const gitRes = await commitAndPush(
    backlogDir,
    [ticketRelativePath(ticket.frontmatter.id), ...extraPaths],
    message,
  );
  return { ticket, ...gitRes };
}

export async function executeCreateTicket(
  ctx: LockedBacklogContext,
  input: CreateTicketInput,
  commitAndPush: CommitAndPushFn,
): Promise<MutationResult> {
  const preview = buildCreatedTicket(
    `${ctx.config.project.ticketPrefix}-0001`,
    input,
    ctx.actor,
    ctx.byId,
    ctx.timestamp,
    ctx.epicsById,
  );
  assertTicketMatchesConfig(preview.frontmatter, ctx.config);
  const id = await allocateNextTicketId(ctx.backlogDir, ctx.config.project.ticketPrefix);
  const ticket: Ticket = {
    ...preview,
    frontmatter: { ...preview.frontmatter, id },
  };
  return saveAndCommitTicketOp(
    ctx.backlogDir,
    ticket,
    `${id} crear "${ticket.frontmatter.title}" [${ctx.actor.actor}]`,
    commitAndPush,
    ['next-id'],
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
      `Tipo inválido para propose: "${input.type}". Permitidos: ${PROPOSE_TYPES.join(', ')}.`,
    );
  }
  const preview = buildProposedTicket(
    `${ctx.config.project.ticketPrefix}-0001`,
    input,
    ctx.actor,
    ctx.byId,
    ctx.timestamp,
    ctx.epicsById,
  );
  assertTicketMatchesConfig(preview.frontmatter, ctx.config);
  const id = await allocateNextTicketId(ctx.backlogDir, ctx.config.project.ticketPrefix);
  const ticket: Ticket = {
    ...preview,
    frontmatter: { ...preview.frontmatter, id },
  };
  return saveAndCommitTicketOp(
    ctx.backlogDir,
    ticket,
    `${id} proponer desde ${input.parent} [${ctx.actor.actor}]`,
    commitAndPush,
    ['next-id'],
  );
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
  if (patch.area !== undefined || patch.phase !== undefined) {
    assertTicketMatchesConfig(updated.frontmatter, ctx.config);
  }
  return saveAndCommitTicketOp(
    ctx.backlogDir,
    updated,
    `${ticket.frontmatter.id} editar ficha [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

export async function executeAssignTicket(
  ticket: Ticket,
  ctx: LockedBacklogContext,
  orca: OrcaCliPort,
  dispatchId: string,
  explicitSessionId: string | null | undefined,
  commitAndPush: CommitAndPushFn,
): Promise<MutationResult> {
  const sessionId = await resolveDispatchSessionId(orca, dispatchId, explicitSessionId);
  const updated = applyAssignToTicket(ticket, dispatchId, sessionId, ctx.actor, ctx.timestamp);
  return saveAndCommitTicketOp(
    ctx.backlogDir,
    updated,
    `${ticket.frontmatter.id} asignar ${dispatchId} [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

export async function executeMoveTicket(
  ticket: Ticket,
  ctx: LockedBacklogContext,
  toStatus: TicketStatus,
  options: MoveTicketOptions,
  commitAndPush: CommitAndPushFn,
): Promise<MutationResult> {
  const { updated, fromStatus } = applyTransitionToTicket(
    ticket,
    toStatus,
    ctx.actor,
    ctx.byId,
    options,
    ctx.timestamp,
  );
  return saveAndCommitTicketOp(
    ctx.backlogDir,
    updated,
    `${ticket.frontmatter.id} ${fromStatus} → ${toStatus} [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

export type { ActorContext, TicketFrontmatter };
