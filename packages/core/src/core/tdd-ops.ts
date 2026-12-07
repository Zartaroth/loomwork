import { existsSync } from 'node:fs';
import { BacklogError } from '../domain/errors.ts';
import type { TicketFrontmatter } from '../domain/types.ts';
import type { BacklogLocations } from '../infra/worktree.ts';
import { canActorPerformAction } from '../domain/permissions.ts';
import { appendLogEntry, serializeTicketSections } from '../domain/sections.ts';
import {
  matchesTestFilePatterns,
  resolveTddConfig,
  resolveTicketTddPolicy,
} from '../domain/tdd.ts';
import {
  evaluateTestFileContract,
  renderTestContractSection,
  upsertReportSubsection,
  type ContractFileResult,
} from '../domain/test-contract.ts';
import type { Ticket, TicketTdd, TicketTddUnlock } from '../domain/types.ts';
import {
  findRebasedCommitByPatchId,
  findRenamedContractTarget,
  getCodeHeadInfo,
  isCommitAncestor,
  listCommitAddedOrModifiedFiles,
  readFileAtCodeCommit,
  resolveCodeCommitSha,
} from '../infra/code-git.ts';
import { ticketRelativePath, writeTicket } from '../infra/storage.ts';
import type { CommitAndPushFn } from './service-ops.ts';
import type {
  LockedBacklogContext,
  MutationResult,
  RedTicketOptions,
  UnlockTestOptions,
  VerifyContractResult,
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

async function saveAndCommitTddTicket(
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
      `${id} already has a recorded red commit (${ticket.frontmatter.tdd.red}). Use "unlock-test" to change the test contract.`,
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
        red: sha,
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

export async function executeVerifyTicket(
  ticket: Ticket,
  ctx: LockedBacklogContext,
  codeWorktreeDir: string,
  commitAndPush: CommitAndPushFn,
): Promise<VerifyContractResult> {
  const perm = canActorPerformAction('verify', ctx.actor, ticket.frontmatter);
  if (!perm.allowed) {
    throw new BacklogError('PERMISSION_DENIED', perm.reason);
  }

  const id = ticket.frontmatter.id;
  const existingTdd = ticket.frontmatter.tdd;
  if (!existingTdd?.red) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `${id} has no recorded red commit; run "red ${id}" first.`,
    );
  }

  const redSha = existingTdd.red;
  let resolvedRedCommit = redSha;
  let rebased = false;

  const isAncestor = await isCommitAncestor(codeWorktreeDir, redSha, 'HEAD');
  if (!isAncestor) {
    const rebasedSha = await findRebasedCommitByPatchId(codeWorktreeDir, redSha);
    if (!rebasedSha) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Recorded red commit ${redSha.slice(0, 7)} is not an ancestor of HEAD and no commit in HEAD history matches its git patch-id. Use "unlock-test" to update the test contract.`,
      );
    }
    resolvedRedCommit = rebasedSha;
    rebased = true;
  }

  const headInfo = await getCodeHeadInfo(codeWorktreeDir);
  const unlocksByFile = new Map<string, TicketTddUnlock>();
  for (const unlock of existingTdd.unlocks ?? []) {
    unlocksByFile.set(unlock.file, unlock);
  }

  const results: ContractFileResult[] = [];
  for (const file of existingTdd.tests) {
    const unlock = unlocksByFile.get(file);
    if (unlock) {
      results.push({
        file,
        status: 'unlocked',
        findings: [],
        unlockReason: unlock.reason,
      });
      continue;
    }

    const [redContent, headContent] = await Promise.all([
      readFileAtCodeCommit(codeWorktreeDir, resolvedRedCommit, file),
      readFileAtCodeCommit(codeWorktreeDir, 'HEAD', file),
    ]);
    const renamedTo =
      headContent === null
        ? await findRenamedContractTarget(codeWorktreeDir, resolvedRedCommit, 'HEAD', file)
        : null;

    const findings = evaluateTestFileContract({
      file,
      redContent: redContent ?? '',
      headContent,
      renamedTo,
    });
    results.push({
      file,
      status: findings.length === 0 ? 'ok' : 'flagged',
      findings,
    });
  }

  const ok = results.every((row) => row.status !== 'flagged');
  const contractSection = renderTestContractSection(
    results,
    rebased ? { rebasedFrom: redSha, rebasedTo: resolvedRedCommit } : {},
  );
  const nextReport = upsertReportSubsection(
    ticket.sections.report,
    '### Test contract',
    contractSection,
  );
  const nextSections = { ...ticket.sections, report: nextReport };
  const nextTdd: TicketTdd = {
    ...existingTdd,
    verified: {
      at: ctx.timestamp,
      ok,
      commit: headInfo.sha,
    },
  };

  const updated: Ticket = {
    frontmatter: {
      ...ticket.frontmatter,
      tdd: nextTdd,
      history: [
        ...ticket.frontmatter.history,
        { at: ctx.timestamp, by: ctx.actor.actor, action: 'verify' },
      ],
    },
    sections: nextSections,
    body: serializeTicketSections(nextSections),
  };

  const saved = await saveAndCommitTddTicket(
    ctx.backlogDir,
    updated,
    `${id} verify ${ok ? 'ok' : 'flagged'} [${ctx.actor.actor}]`,
    commitAndPush,
  );

  return {
    ...saved,
    ok,
    redCommit: redSha,
    resolvedRedCommit,
    rebased,
    files: results,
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
    return;
  }

  const verifiedAtMs = Date.parse(tdd.verified.at);
  if (Number.isNaN(verifiedAtMs) || verifiedAtMs < headInfo.committedAtMs) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Cannot send ${fm.id} to review: code commits were added after the last verify. Run "verify ${fm.id}" again.`,
    );
  }
}
