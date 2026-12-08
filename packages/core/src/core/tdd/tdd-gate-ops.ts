import {
  BacklogError,
  appendLogEntry,
  canActorPerformAction,
  isTicketCritical,
  resolveTddRedAuthor,
  resolveTicketTddPolicy,
  serializeTicketSections,
  type ActorContext,
  type Ticket,
  type TicketFrontmatter,
  type TicketId,
  type TicketTddUnlock,
} from '../../domain/index.ts';
import { getCodeHeadInfo } from '../../infra/index.ts';
import type {
  CommitAndPushFn,
  LockedBacklogContext,
  MutationResult,
  ServiceRuntime,
  UnlockTestOptions,
} from '../shared/index.ts';
import { saveAndCommitTddTicket } from './tdd-ops.ts';

function normalizeRepoPath(rawPath: string): string {
  return rawPath.trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

export function unlockTestWorkflow(
  rt: ServiceRuntime,
  id: TicketId,
  options: UnlockTestOptions,
): Promise<MutationResult> {
  return rt.mutateTicket('unlock-test', id, (ticket, ctx) =>
    executeUnlockTestTicket(ticket, ctx, options, rt.commitFn),
  );
}

export async function executeUnlockTestTicket(
  ticket: Ticket,
  ctx: LockedBacklogContext,
  options: UnlockTestOptions,
  commitAndPush: CommitAndPushFn,
): Promise<MutationResult> {
  const perm = canActorPerformAction('unlock-test', ctx.actor, ticket.frontmatter);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }

  const id = ticket.frontmatter.id;
  const reason = options.reason.trim();
  if (reason.length === 0) {
    throw new BacklogError('VALIDATION_ERROR', 'The unlock-test reason cannot be empty.');
  }

  const existingTdd = ticket.frontmatter.tdd;
  if (!existingTdd?.red) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `${id} has no recorded red commit; there are no locked contract tests to unlock.`,
    );
  }

  const file = normalizeRepoPath(options.file);
  if (!existingTdd.tests.includes(file)) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `File "${file}" is not a contract test of ${id} (contract tests: ${existingTdd.tests.join(', ')}).`,
    );
  }

  const nextUnlocks: TicketTddUnlock[] = [
    ...(existingTdd.unlocks ?? []).filter((u) => u.file !== file),
    {
      file,
      reason,
      at: ctx.timestamp,
      by: ctx.actor.actor,
    },
  ];

  const nextLog = appendLogEntry(
    ticket.sections.log,
    ctx.timestamp,
    ctx.actor.actor,
    `unlock-test ${file}: ${reason}`,
  );
  const nextSections = { ...ticket.sections, log: nextLog };

  const updated: Ticket = {
    frontmatter: {
      ...ticket.frontmatter,
      tdd: {
        ...existingTdd,
        unlocks: nextUnlocks,
      },
      history: [
        ...ticket.frontmatter.history,
        {
          at: ctx.timestamp,
          by: ctx.actor.actor,
          action: 'unlock-test',
          reason: `${file}: ${reason}`,
        },
      ],
    },
    sections: nextSections,
    body: serializeTicketSections(nextSections),
  };

  return saveAndCommitTddTicket(
    ctx.backlogDir,
    updated,
    `${id} unlock-test ${file} [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

/**
 * Checks the TDD gate before moving to `in-review` (§9.3).
 */
export async function assertTddReviewGate(
  ticket: Ticket,
  ctx: LockedBacklogContext,
  codeWorktreeDir: string,
): Promise<void> {
  const fm = ticket.frontmatter;
  const policy = resolveTicketTddPolicy(fm.type, fm.size, ctx.config);
  if (policy === 'none') {
    return;
  }

  const tdd = fm.tdd;
  if (policy === 'required' && !tdd?.red) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Cannot send ${fm.id} to review: TDD policy is "required" for ${fm.type} (${fm.size}), missing recorded red commit (run "red ${fm.id}").`,
    );
  }

  if (!tdd?.red) {
    // policy === 'optional' without a red commit: allowed.
    return;
  }

  if (!tdd.verified) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Cannot send ${fm.id} to review: contract tests have not been verified (run "verify ${fm.id}").`,
    );
  }

  if (!tdd.verified.ok) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Cannot send ${fm.id} to review: the last verify failed; fix contract violations or request "unlock-test", then run "verify ${fm.id}".`,
    );
  }

  const headInfo = await getCodeHeadInfo(codeWorktreeDir);
  if (tdd.verified.commit !== undefined) {
    if (tdd.verified.commit !== headInfo.sha) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Cannot send ${fm.id} to review: code commits were added after the last verify (${tdd.verified.commit.slice(0, 7)} != ${headInfo.sha.slice(0, 7)}). Run "verify ${fm.id}" again.`,
      );
    }
  } else {
    const verifiedAtMs = Date.parse(tdd.verified.at);
    if (Number.isNaN(verifiedAtMs) || verifiedAtMs < headInfo.committedAtMs) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Cannot send ${fm.id} to review: code commits were added after the last verify. Run "verify ${fm.id}" again.`,
      );
    }
  }

  if (policy === 'required' && isTicketCritical(fm, ctx.config)) {
    assertSeparateTesterForReview(fm, ctx.actor);
  }
}

function assertSeparateTesterForReview(fm: TicketFrontmatter, actor: ActorContext): void {
  const redAuthor = resolveTddRedAuthor(fm);
  if (!redAuthor) {
    return;
  }
  if (redAuthor.by === null && redAuthor.dispatch === null) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Cannot send ${fm.id} to review: ${fm.id} is critical and requires a separate tester, but the red commit author is unknown.`,
    );
  }
  if (redAuthor.dispatch !== null && actor.dispatchId !== null) {
    if (redAuthor.dispatch === actor.dispatchId) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Cannot send ${fm.id} to review: ${fm.id} is critical and requires a separate tester, but the red commit was recorded by the same dispatch (${actor.dispatchId}).`,
      );
    }
    return;
  }
  if (redAuthor.by === actor.actor) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Cannot send ${fm.id} to review: ${fm.id} is critical and requires a separate tester, but the red commit was recorded by the same actor (${actor.actor}).`,
    );
  }
}
