import { BacklogError } from '../domain/errors.ts';
import { canActorPerformAction } from '../domain/permissions.ts';
import { serializeTicketSections } from '../domain/sections.ts';
import { getTddRedSha, resolveTddConfig, type TddConfig } from '../domain/tdd.ts';
import {
  evaluateTestFileContract,
  renderTestContractSection,
  upsertReportSubsection,
  type ContractFileResult,
} from '../domain/test-contract.ts';
import { renderEvidenceSection, type VerifyEvidenceEntry } from '../domain/test-runner.ts';
import type { Ticket, TicketId, TicketTdd, TicketTddUnlock } from '../domain/types.ts';
import {
  findRebasedCommitByPatchId,
  findRenamedContractTarget,
  getCodeHeadInfo,
  isCommitAncestor,
  readFileAtCodeCommit,
} from '../infra/code-git.ts';
import type { BacklogLocations } from '../infra/worktree.ts';
import type { CommitAndPushFn } from './service-ops.ts';
import type { LockedBacklogContext, VerifyContractResult } from './service-types.ts';
import { ensureRunsGitignored, resolveCodeWorktreeDir, saveAndCommitTddTicket } from './tdd-ops.ts';
import { executeVerifyEvidenceRuns, type TddWorkflowHost } from './test-runner-ops.ts';

export interface PreparedVerifyTicket {
  ticketId: TicketId;
  backlogDir: string;
  codeWorktreeDir: string;
  tddConfig: TddConfig;
  contractTests: string[];
  areas: string[];
  redCommit: string;
  resolvedRedCommit: string;
  rebased: boolean;
  headCommitSha: string;
  files: ContractFileResult[];
  contractOk: boolean;
}

export async function prepareVerifyTicket(
  ticket: Ticket,
  ctx: LockedBacklogContext,
  locations: BacklogLocations,
  commitAndPush: CommitAndPushFn,
): Promise<PreparedVerifyTicket> {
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

  const codeWorktreeDir = resolveCodeWorktreeDir(locations, ticket.frontmatter);
  const redSha = getTddRedSha(existingTdd.red);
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

  await ensureRunsGitignored(ctx.backlogDir, ctx.actor.actor, commitAndPush);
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

  return {
    ticketId: id,
    backlogDir: ctx.backlogDir,
    codeWorktreeDir,
    tddConfig: resolveTddConfig(ctx.config),
    contractTests: [...existingTdd.tests],
    areas: [...ticket.frontmatter.area],
    redCommit: redSha,
    resolvedRedCommit,
    rebased,
    headCommitSha: headInfo.sha,
    files: results,
    contractOk: results.every((row) => row.status !== 'flagged'),
  };
}

export async function finalizeVerifyTicket(
  ticket: Ticket,
  ctx: LockedBacklogContext,
  prepared: PreparedVerifyTicket,
  evidence: VerifyEvidenceEntry[],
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

  const evidenceOk = evidence.every((entry) => entry.ok);
  const ok = prepared.contractOk && evidenceOk;
  const contractSection = renderTestContractSection(
    prepared.files,
    prepared.rebased
      ? { rebasedFrom: prepared.redCommit, rebasedTo: prepared.resolvedRedCommit }
      : {},
  );
  const evidenceSection = renderEvidenceSection(evidence);
  const withContract = upsertReportSubsection(
    ticket.sections.report,
    '### Test contract',
    contractSection,
  );
  const nextReport = upsertReportSubsection(withContract, '### Evidence', evidenceSection);
  const nextSections = { ...ticket.sections, report: nextReport };
  const nextTdd: TicketTdd = {
    ...existingTdd,
    verified: {
      at: ctx.timestamp,
      ok,
      commit: prepared.headCommitSha,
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

  const commitLabel = ok ? 'ok' : prepared.contractOk ? 'failed' : 'flagged';
  const saved = await saveAndCommitTddTicket(
    ctx.backlogDir,
    updated,
    `${id} verify ${commitLabel} [${ctx.actor.actor}]`,
    commitAndPush,
  );

  return {
    ...saved,
    ok,
    contractOk: prepared.contractOk,
    redCommit: prepared.redCommit,
    resolvedRedCommit: prepared.resolvedRedCommit,
    rebased: prepared.rebased,
    files: prepared.files,
    evidence,
  };
}

/**
 * Orquesta las tres fases de `verify <id>` liberando el bloqueo del backlog mientras se ejecutan
 * los comandos de tests y checks.
 */
export async function runVerifyWorkflow(
  host: TddWorkflowHost,
  id: TicketId,
): Promise<VerifyContractResult> {
  const locations = await host.resolveLocations();
  const prepared = await host.mutateTicket('verify:prepare', id, (ticket, ctx) =>
    prepareVerifyTicket(ticket, ctx, locations, host.commitFn),
  );
  const evidence = await executeVerifyEvidenceRuns({
    ticketId: prepared.ticketId,
    backlogDir: prepared.backlogDir,
    codeWorktreeDir: prepared.codeWorktreeDir,
    tddConfig: prepared.tddConfig,
    contractTests: prepared.contractTests,
    areas: prepared.areas,
    env: host.env,
  });
  return host.mutateTicket<VerifyContractResult>('verify', id, (ticket, ctx) =>
    finalizeVerifyTicket(ticket, ctx, prepared, evidence, host.commitFn),
  );
}
