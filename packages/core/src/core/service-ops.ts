import fs from 'node:fs/promises';
import path from 'node:path';
import { assertTicketMatchesConfig } from '../domain/config-rules.ts';
import { BacklogError } from '../domain/errors.ts';
import { evaluateTransition } from '../domain/permissions.ts';
import { evaluateDefinitionOfReady, formatDorFailure } from '../domain/readiness.ts';
import { evaluateWipForStart, formatWipViolation } from '../domain/wip.ts';
import { isForeignHistoryEntry } from '../domain/history-entry.ts';
import {
  PROPOSE_TYPES,
  type ActorContext,
  type Ticket,
  type TicketFrontmatter,
  type TicketId,
  type TicketStatus,
} from '../domain/types.ts';
import { resolveDispatchAssignment, type OrcaCliPort } from '../infra/actor.ts';
import { readAllEpics } from '../infra/epic-storage.ts';
import { parseTicket, serializeTicket } from '../domain/codec.ts';
import { isPathInHead, unstagePaths } from '../infra/git.ts';
import { formatTicketId, readNextIdNumber, writeNextIdNumber } from '../infra/id-allocator.ts';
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
import { assertTddReviewGate } from './tdd-ops.ts';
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

function resolveDefaultTicketRole(config: LockedBacklogContext['config']): string {
  if ('builder' in config.roster) {
    return 'builder';
  }
  return Object.keys(config.roster).find((k) => k !== 'orchestrator') ?? 'orchestrator';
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

export async function executeMoveTicket(
  ticket: Ticket,
  ctx: LockedBacklogContext,
  toStatus: TicketStatus,
  options: MoveTicketOptions,
  commitAndPush: CommitAndPushFn,
  codeWorktreeDir?: string,
): Promise<MutationResult> {
  if (options.force && ctx.actor.role !== 'owner') {
    throw new BacklogError(
      'PERMISSION_DENIED',
      `Only the Owner can use --force (actor: ${ctx.actor.actor}).`,
    );
  }
  if (toStatus === 'ready') {
    assertDefinitionOfReady(ticket, ctx);
  }
  const forced =
    ticket.frontmatter.status === 'ready' && toStatus === 'planning'
      ? assertWipLimits(ticket, ctx, options)
      : false;
  if (toStatus === 'in-review') {
    const preCheck = evaluateTransition(ticket.frontmatter, toStatus, ctx.actor, {
      ticketsById: ctx.byId,
      reason: options.reason,
      pr: options.pr,
    });
    if (preCheck.allowed && codeWorktreeDir) {
      await assertTddReviewGate(ticket, ctx, codeWorktreeDir);
    }
  }
  const { updated, fromStatus } = applyTransitionToTicket(
    ticket,
    toStatus,
    ctx.actor,
    ctx.byId,
    options,
    ctx.timestamp,
  );
  if (forced) {
    const last = updated.frontmatter.history.at(-1);
    if (last && !isForeignHistoryEntry(last)) {
      last.forced = true;
      last.reason ??= forced;
    }
  }
  return saveAndCommitTicketOp(
    ctx.backlogDir,
    updated,
    `${ticket.frontmatter.id} ${fromStatus} → ${toStatus} [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

/**
 * Definition of Ready (§4.5) on every entry to `ready`. It is only evaluated if the actor can make
 * the transition: this way a denied permission keeps its error, and the DoR lists all the rules
 * unmet (dependencies included) before the state machine's dependency check.
 */
function assertDefinitionOfReady(ticket: Ticket, ctx: LockedBacklogContext): void {
  const permission = evaluateTransition(ticket.frontmatter, 'ready', ctx.actor, {
    ignoreInputRequirements: true,
  });
  if (!permission.allowed) {
    return;
  }
  const report = evaluateDefinitionOfReady(
    ticket.frontmatter,
    ticket.sections.spec,
    ctx.config,
    ctx.byId,
  );
  const failed = report.rules.filter((r) => !r.ok);
  // Pending dependencies only on a transition that already requires them: the
  // DEPENDENCY_NOT_MET of the state machine is kept.
  const onlyDeps = failed.length === 1 && failed[0]?.id === 'deps';
  if (failed.length > 0 && !(onlyDeps && permission.spec.requiresDepsDone)) {
    throw new BacklogError('DOR_FAILED', formatDorFailure(report), {
      ticketId: report.ticketId,
      rules: report.rules,
    });
  }
}

/**
 * WIP limits (§4.6) on `ready → planning`. Returns the reason to record if the Owner
 * forces them, or `false` if they fit.
 */
function assertWipLimits(
  ticket: Ticket,
  ctx: LockedBacklogContext,
  options: MoveTicketOptions,
): string | false {
  const violations = evaluateWipForStart(ticket.frontmatter, ctx.actor, ctx.byId, ctx.config);
  if (violations.length === 0) {
    return false;
  }
  const message = violations.map(formatWipViolation).join(' ');
  if (options.force && ctx.actor.role === 'owner') {
    return `--force: ${message}`;
  }
  throw new BacklogError(
    'WIP_LIMIT',
    `Cannot start ${ticket.frontmatter.id}: ${message} Finish or unassign a ticket first${
      ctx.actor.role === 'owner' ? ', or pass --force' : ''
    }.`,
    { ticketId: ticket.frontmatter.id, violations },
  );
}

export type { ActorContext, TicketFrontmatter };
