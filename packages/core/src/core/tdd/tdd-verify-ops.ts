import {
  BacklogError,
  appendLogEntry,
  canActorPerformAction,
  evaluateTestFileContract,
  getTddRedSha,
  renderEvidenceSection,
  renderTestContractSection,
  resolveTddConfig,
  resolveTicketTddPolicy,
  serializeTicketSections,
  upsertReportSubsection,
  type ContractFileResult,
  type TddConfig,
  type TddPolicyValue,
  type Ticket,
  type TicketId,
  type TicketTdd,
  type TicketTddUnlock,
  type VerifyEvidenceEntry,
} from '../../domain/index.ts';
import {
  findRebasedCommitByPatchId,
  findRenamedContractTarget,
  getCodeHeadInfo,
  isCommitAncestor,
  readFileAtCodeCommit,
  type BacklogLocations,
} from '../../infra/index.ts';
import type {
  CommitAndPushFn,
  LockedBacklogContext,
  VerifyContractResult,
} from '../shared/index.ts';
import { ensureRunsGitignored, resolveCodeWorktreeDir, saveAndCommitTddTicket } from './tdd-ops.ts';
import { executeVerifyEvidenceRuns, type TddWorkflowHost } from './test-runner-ops.ts';

export interface PreparedVerifyTicket {
  ticketId: TicketId;
  backlogDir: string;
  codeWorktreeDir: string;
  tddConfig: TddConfig;
  policy: TddPolicyValue;
  contractTests: string[];
  areas: string[];
  redCommit: string | null;
  resolvedRedCommit: string | null;
  rebased: boolean;
  headCommitSha: string;
  files: ContractFileResult[];
  contractOk: boolean;
}

async function resolveVerifiedRedCommit(
  codeWorktreeDir: string,
  redSha: string,
  baseBranch?: string,
): Promise<{ resolvedRedCommit: string; rebased: boolean }> {
  const isAncestor = await isCommitAncestor(codeWorktreeDir, redSha, 'HEAD');
  if (isAncestor) {
    return { resolvedRedCommit: redSha, rebased: false };
  }
  const rebasedSha = await findRebasedCommitByPatchId(codeWorktreeDir, redSha, baseBranch);
  if (!rebasedSha) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Recorded red commit ${redSha.slice(0, 7)} is not an ancestor of HEAD and no commit in HEAD history matches its git patch-id. Use "unlock-test" to update the test contract.`,
    );
  }
  return { resolvedRedCommit: rebasedSha, rebased: true };
}

async function evaluateContractFiles(
  codeWorktreeDir: string,
  resolvedRedCommit: string,
  existingTdd: TicketTdd,
): Promise<ContractFileResult[]> {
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
  return results;
}

function formatNoRedVerifyLogText(
  ok: boolean,
  policy: TddPolicyValue,
  evidence: readonly VerifyEvidenceEntry[],
  headCommitSha: string,
): string {
  const passedCount = evidence.filter((entry) => entry.ok).length;
  return `verify ${ok ? 'ok' : 'failed'} (no red commit, policy ${policy}; ${passedCount}/${evidence.length} check(s) passed, commit ${headCommitSha.slice(0, 7)})`;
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
  const policy = resolveTicketTddPolicy(
    ticket.frontmatter.type,
    ticket.frontmatter.size,
    ctx.config,
  );
  const existingTdd = ticket.frontmatter.tdd;
  const codeWorktreeDir = resolveCodeWorktreeDir(locations, ticket.frontmatter);

  if (!existingTdd?.red) {
    if (policy === 'required') {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `${id} has no recorded red commit; run "red ${id}" first.`,
      );
    }
    await ensureRunsGitignored(ctx.backlogDir, ctx.actor.actor, commitAndPush);
    const headInfo = await getCodeHeadInfo(codeWorktreeDir);
    return {
      ticketId: id,
      backlogDir: ctx.backlogDir,
      codeWorktreeDir,
      tddConfig: resolveTddConfig(ctx.config),
      policy,
      contractTests: [],
      areas: [...ticket.frontmatter.area],
      redCommit: null,
      resolvedRedCommit: null,
      rebased: false,
      headCommitSha: headInfo.sha,
      files: [],
      contractOk: true,
    };
  }

  const redSha = getTddRedSha(existingTdd.red);
  const { resolvedRedCommit, rebased } = await resolveVerifiedRedCommit(
    codeWorktreeDir,
    redSha,
    resolveTddConfig(ctx.config).baseBranch,
  );
  await ensureRunsGitignored(ctx.backlogDir, ctx.actor.actor, commitAndPush);
  const headInfo = await getCodeHeadInfo(codeWorktreeDir);
  const results = await evaluateContractFiles(codeWorktreeDir, resolvedRedCommit, existingTdd);

  return {
    ticketId: id,
    backlogDir: ctx.backlogDir,
    codeWorktreeDir,
    tddConfig: resolveTddConfig(ctx.config),
    policy,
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
  if (!existingTdd?.red && prepared.policy === 'required') {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `${id} has no recorded red commit; run "red ${id}" first.`,
    );
  }

  const evidenceOk = evidence.every((entry) => entry.ok);
  const ok = prepared.contractOk && evidenceOk;
  const hasRed = prepared.redCommit !== null && existingTdd?.red !== undefined;

  const contractSection = renderTestContractSection(
    prepared.files,
    hasRed
      ? prepared.rebased && prepared.resolvedRedCommit
        ? { rebasedFrom: prepared.redCommit!, rebasedTo: prepared.resolvedRedCommit }
        : {}
      : { noRedPolicy: prepared.policy },
  );
  const evidenceSection = renderEvidenceSection(evidence);
  const withContract = upsertReportSubsection(
    ticket.sections.report,
    '### Test contract',
    contractSection,
  );
  const nextReport = upsertReportSubsection(withContract, '### Evidence', evidenceSection);
  const nextLog = hasRed
    ? ticket.sections.log
    : appendLogEntry(
        ticket.sections.log,
        ctx.timestamp,
        ctx.actor.actor,
        formatNoRedVerifyLogText(ok, prepared.policy, evidence, prepared.headCommitSha),
      );
  const nextSections = { ...ticket.sections, log: nextLog, report: nextReport };
  const nextTdd: TicketTdd | undefined = hasRed
    ? {
        ...existingTdd,
        verified: {
          at: ctx.timestamp,
          ok,
          commit: prepared.headCommitSha,
        },
      }
    : existingTdd;

  const updated: Ticket = {
    frontmatter: {
      ...ticket.frontmatter,
      ...(nextTdd !== undefined ? { tdd: nextTdd } : {}),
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
    policy: prepared.policy,
    redCommit: prepared.redCommit,
    resolvedRedCommit: prepared.resolvedRedCommit,
    rebased: prepared.rebased,
    files: prepared.files,
    evidence,
  };
}

/**
 * Orchestrates the three phases of `verify <id>`, releasing the backlog lock while they run
 * the test and check commands.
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
