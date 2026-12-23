import { existsSync } from 'node:fs';
import {
  BacklogError,
  canActorPerformAction,
  getTddRedSha,
  matchesTestFilePatterns,
  resolveTddConfig,
  type TddConfig,
  type Ticket,
  type TicketFrontmatter,
  type TicketId,
} from '../../domain/index.ts';
import {
  GITIGNORE_RELATIVE_PATH,
  ensureGitignoreEntries,
  listCommitAddedOrModifiedFiles,
  resolveCodeCommitSha,
  ticketRelativePath,
  writeTicket,
  type BacklogLocations,
} from '../../infra/index.ts';
import type {
  CommitAndPushFn,
  LockedBacklogContext,
  MutationResult,
  RedTicketOptions,
} from '../shared/index.ts';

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
      `ensure runs/ in .gitignore [${actorName}]`,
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
