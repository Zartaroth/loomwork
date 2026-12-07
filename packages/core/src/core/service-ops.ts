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
import { allocateNextTicketId } from '../infra/id-allocator.ts';
import { ticketRelativePath, writeTicket } from '../infra/storage.ts';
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
  const id = await allocateNextTicketId(ctx.backlogDir, ctx.config.project.ticketPrefix);
  const ticket = buildCreatedTicket(id, input, ctx.actor, ctx.byId, ctx.timestamp);
  assertTicketMatchesConfig(ticket.frontmatter, ctx.config);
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
  const id = await allocateNextTicketId(ctx.backlogDir, ctx.config.project.ticketPrefix);
  const ticket = buildProposedTicket(id, input, ctx.actor, ctx.byId, ctx.timestamp);
  assertTicketMatchesConfig(ticket.frontmatter, ctx.config);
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
  const updated = applyEditToTicket(ticket, patch, ctx.actor, ctx.byId, ctx.timestamp);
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
