import {
  BacklogError,
  assertTicketIdMatchesPrefix,
  evaluateDefinitionOfReady,
  evaluateTransition,
  evaluateWipForStart,
  formatDorFailure,
  formatWipViolation,
  isForeignHistoryEntry,
  isTicketOwnedByActor,
  parsePlanTasks,
  type ActorContext,
  type Ticket,
  type TicketFrontmatter,
  type TicketId,
  type TicketStatus,
} from '../../domain/index.ts';
import { readBacklogConfig, readTicket } from '../../infra/index.ts';
import {
  saveAndCommitTicketOp,
  type CommitAndPushFn,
  type LockedBacklogContext,
  type MoveTicketOptions,
  type MutationResult,
  type ServiceRuntime,
} from '../shared/index.ts';
import { assertTddReviewGate, resolveCodeWorktreeDir } from '../tdd/index.ts';

/**
 * Approving an imported proposal links it to the issue it came from, so the sync adopts that
 * issue. Rejecting never does: the original issue stays untouched.
 */
function linkImportedIssue(
  frontmatter: TicketFrontmatter,
  toStatus: TicketStatus,
): TicketFrontmatter['github'] {
  if (
    frontmatter.status === 'proposed' &&
    toStatus === 'backlog' &&
    frontmatter.github === null &&
    frontmatter.importedFrom !== undefined
  ) {
    return { issue: frontmatter.importedFrom.issue, item: null };
  }
  return frontmatter.github;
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
    if (spec.requiresDepsDone && evaluation.reason.includes('dependencies')) {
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
        `Cannot submit the plan of ${ticket.frontmatter.id} because the Plan section has no tasks (- [ ] T1 ...).`,
      );
    }
  }

  if (toStatus === 'in-review' && ticket.sections.report.trim().length === 0) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Cannot send ${ticket.frontmatter.id} to review because the Report section is empty.`,
    );
  }

  const fm: TicketFrontmatter = {
    ...ticket.frontmatter,
    status: toStatus,
    pr: options.pr !== undefined ? options.pr : ticket.frontmatter.pr,
    branch: options.branch !== undefined ? options.branch : ticket.frontmatter.branch,
    assignee: evaluation.spec.clearsAssignee ? null : ticket.frontmatter.assignee,
    github: linkImportedIssue(ticket.frontmatter, toStatus),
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
      `The shortcut "${shortcut}" requires ${ticket.id} to be in status "${expected}" (current status: "${ticket.status}").`,
    );
  }
}

export function resolvePlanSubmitTarget(ticket: TicketFrontmatter): TicketStatus {
  if (ticket.status !== 'planning') {
    throw new BacklogError(
      'INVALID_TRANSITION',
      `The shortcut "plan-submit" requires ${ticket.id} to be in status "planning" (current status: "${ticket.status}").`,
    );
  }
  return ticket.size === 'L' || ticket.size === 'XL' ? 'plan-review' : 'in-progress';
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

export function moveTicket(
  rt: ServiceRuntime,
  id: TicketId,
  toStatus: TicketStatus,
  options: MoveTicketOptions = {},
): Promise<MutationResult> {
  return rt.mutateTicket(`move:${toStatus}`, id, async (ticket, ctx) =>
    executeMoveTicket(
      ticket,
      ctx,
      toStatus,
      options,
      rt.commitFn,
      toStatus === 'in-review'
        ? resolveCodeWorktreeDir(await rt.resolveLocations(), ticket.frontmatter)
        : undefined,
    ),
  );
}

async function readValidatedTicket(rt: ServiceRuntime, id: TicketId): Promise<Ticket> {
  const backlogDir = await rt.resolveInitializedDir();
  assertTicketIdMatchesPrefix(id, (await readBacklogConfig(backlogDir)).project.ticketPrefix);
  return readTicket(backlogDir, id);
}

export async function assertStatusAndMove(
  rt: ServiceRuntime,
  id: TicketId,
  expected: TicketStatus,
  shortcut: string,
  to: TicketStatus,
  options: MoveTicketOptions = {},
): Promise<MutationResult> {
  const current = await readValidatedTicket(rt, id);
  assertShortcutStatus(current.frontmatter, expected, shortcut);
  return moveTicket(rt, id, to, options);
}

export async function planSubmitTicket(rt: ServiceRuntime, id: TicketId): Promise<MutationResult> {
  const current = await readValidatedTicket(rt, id);
  return moveTicket(rt, id, resolvePlanSubmitTarget(current.frontmatter));
}
