import { existsSync } from 'node:fs';
import { BacklogError } from '../domain/errors.ts';
import type { ActorContext, TicketFrontmatter } from '../domain/types.ts';
import type { BacklogLocations } from '../infra/worktree.ts';
import { canActorPerformAction } from '../domain/permissions.ts';
import { appendLogEntry, serializeTicketSections } from '../domain/sections.ts';
import {
  getTddRedSha,
  isTicketCritical,
  matchesTestFilePatterns,
  resolveTddConfig,
  resolveTddRedAuthor,
  resolveTicketTddPolicy,
  type TddConfig,
} from '../domain/tdd.ts';
import type { Ticket, TicketId, TicketTddUnlock } from '../domain/types.ts';
import {
  getCodeHeadInfo,
  listCommitAddedOrModifiedFiles,
  resolveCodeCommitSha,
} from '../infra/code-git.ts';
import {
  ensureGitignoreEntries,
  GITIGNORE_RELATIVE_PATH,
  ticketRelativePath,
  writeTicket,
} from '../infra/storage.ts';
import type { CommitAndPushFn } from './service-ops.ts';
import type {
  LockedBacklogContext,
  MutationResult,
  RedTicketOptions,
  UnlockTestOptions,
} from './service-types.ts';

function normalizeRepoPath(rawPath: string): string {
  return rawPath.trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

export function resolveCodeWorktreeDir(
  locations: BacklogLocations,
  ticket?: TicketFrontmatter,
): string {
  if (locations.currentWorktreeDir !== locations.mainWorktreeDir) {
    return locations.currentWorktreeDir;
  }
  const assignedWorktree = ticket?.assignee?.worktree;
  if (assignedWorktree && existsSync(assignedWorktree)) {
    return assignedWorktree;
  }
  return locations.currentWorktreeDir;
}

export async function saveAndCommitTddTicket(
  backlogDir: string,
  ticket: Ticket,
  message: string,
  commitAndPush: CommitAndPushFn,
): Promise<MutationResult> {
  await writeTicket(backlogDir, ticket);
  const gitRes = await commitAndPush(
    backlogDir,
    [ticketRelativePath(ticket.frontmatter.id)],
    message,
  );
  return { ticket, ...gitRes };
}

export async function runRedWorkflow(
  host: {
    mutateTicket: <TResult>(
      lockOwner: string,
      id: TicketId,
      fn: (ticket: Ticket, ctx: LockedBacklogContext) => Promise<TResult> | TResult,
    ) => Promise<TResult>;
    resolveLocations: () => Promise<BacklogLocations>;
    commitFn: CommitAndPushFn;
  },
  id: TicketId,
  options: RedTicketOptions = {},
): Promise<MutationResult> {
  const locations = await host.resolveLocations();
  return host.mutateTicket('red', id, (ticket, ctx) =>
    executeRedTicket(ticket, ctx, locations.currentWorktreeDir, options, host.commitFn),
  );
}

export async function executeRedTicket(
  ticket: Ticket,
  ctx: LockedBacklogContext,
  codeWorktreeDir: string,
  options: RedTicketOptions,
  commitAndPush: CommitAndPushFn,
): Promise<MutationResult> {
  const perm = canActorPerformAction('red', ctx.actor, ticket.frontmatter);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }

  const id = ticket.frontmatter.id;
  if (ticket.frontmatter.tdd?.red) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `${id} already has a recorded red commit (${getTddRedSha(ticket.frontmatter.tdd.red)}). Use "unlock-test" to change the test contract.`,
    );
  }

  const ref = options.commit?.trim() || 'HEAD';
  const sha = await resolveCodeCommitSha(codeWorktreeDir, ref);
  const changedFiles = await listCommitAddedOrModifiedFiles(codeWorktreeDir, sha);
  const tddConfig = resolveTddConfig(ctx.config);
  const testFiles = changedFiles.filter((filePath) =>
    matchesTestFilePatterns(filePath, tddConfig.testFilePatterns),
  );

  if (testFiles.length === 0) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Commit ${sha.slice(0, 7)} contains no test files matching tdd.testFilePatterns (${tddConfig.testFilePatterns.join(', ')}).`,
    );
  }

  const updated: Ticket = {
    frontmatter: {
      ...ticket.frontmatter,
      tdd: {
        red: {
          sha,
          by: ctx.actor.actor,
          dispatch: ctx.actor.dispatchId ?? null,
        },
        tests: testFiles,
      },
      history: [
        ...ticket.frontmatter.history,
        { at: ctx.timestamp, by: ctx.actor.actor, action: 'red' },
      ],
    },
    sections: ticket.sections,
    body: ticket.body,
  };

  return saveAndCommitTddTicket(
    ctx.backlogDir,
    updated,
    `${id} red ${sha.slice(0, 7)} [${ctx.actor.actor}]`,
    commitAndPush,
  );
}

export async function ensureRunsGitignored(
  backlogDir: string,
  actorName: string,
  commitAndPush: CommitAndPushFn,
): Promise<void> {
  const modified = await ensureGitignoreEntries(backlogDir, ['runs/']);
  if (modified) {
    await commitAndPush(
      backlogDir,
      [GITIGNORE_RELATIVE_PATH],
      `asegurar runs/ en .gitignore [${actorName}]`,
    );
  }
}

export interface PreparedTicketTestContext {
  ticketId: TicketId;
  backlogDir: string;
  codeWorktreeDir: string;
  tddConfig: TddConfig;
}

export async function prepareTicketTestContext(
  ticket: Ticket,
  ctx: LockedBacklogContext,
  locations: BacklogLocations,
  commitAndPush: CommitAndPushFn,
): Promise<PreparedTicketTestContext> {
  const perm = canActorPerformAction('test', ctx.actor, ticket.frontmatter);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }
  await ensureRunsGitignored(ctx.backlogDir, ctx.actor.actor, commitAndPush);
  return {
    ticketId: ticket.frontmatter.id,
    backlogDir: ctx.backlogDir,
    codeWorktreeDir: resolveCodeWorktreeDir(locations, ticket.frontmatter),
    tddConfig: resolveTddConfig(ctx.config),
  };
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
    throw new BacklogError('VALIDATION_ERROR', 'El motivo de unlock-test no puede estar vacío.');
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
 * Comprueba la puerta TDD antes de pasar a `in-review` (§9.3).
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
    // policy === 'optional' sin red commit: permitido.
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
