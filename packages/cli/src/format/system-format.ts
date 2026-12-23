import {
  formatRunDuration,
  formatTestRunResult as formatDomainTestRunResult,
  type ActorContext,
  type CheckResult,
  type InitBacklogResult,
  type MigrateSummary,
  type TestRunResult,
  type VerifyContractResult,
} from '@loomwork/core';
import type { SyncInitResult, SyncResult } from '@loomwork/github';

export function formatCheck(result: CheckResult): string {
  const warningLines =
    result.warnings.length > 0
      ? [
          `Warnings (${result.warnings.length}):`,
          ...result.warnings.map((warning) => `  - [${warning.code}] ${warning.message}`),
        ]
      : [];

  const epicPart = result.epicCount > 0 ? ` and ${result.epicCount} epic(s)` : '';
  if (result.ok) {
    return [
      `OK: ${result.ticketCount} tickets${epicPart} validated without errors.`,
      ...warningLines,
    ].join('\n');
  }
  const lines = [
    `ERROR: found ${result.issues.length} problem(s) while validating ${result.ticketCount} ticket(s)${epicPart}:`,
    ...result.issues.map((issue) => `  - [${issue.code}] ${issue.message}`),
    ...warningLines,
  ];
  return lines.join('\n');
}

export function formatWhoami(actor: ActorContext): string {
  return [
    `Actor: ${actor.actor} (role: ${actor.role}, tier: ${actor.tier ?? 'none'})`,
    `Owned ticket: ${actor.ownedTicketId ?? 'none'}`,
    `Rule: ${actor.rule}`,
    `Worktree: ${actor.worktree ?? 'none'}`,
    `Session: ${actor.sessionId ?? 'none'}`,
    `Dispatch: ${actor.dispatchId ?? 'none'}`,
    `Terminal: ${actor.terminalHandle ?? 'none'}`,
    `Reason: ${actor.reason}`,
  ].join('\n');
}

export function formatInitResult(result: InitBacklogResult): string {
  if (result.alreadyInitialized) {
    return `Backlog already initialized in ${result.backlogDir}.`;
  }
  return `Backlog initialized in ${result.backlogDir} (files created: ${result.createdFiles.join(', ') || 'none'}).`;
}

export function formatMigrateSummary(summary: MigrateSummary): string {
  const prefix = summary.dryRun ? '[DRY-RUN] ' : '';
  const pendingOrApplied = summary.results.filter((r) => r.applied || r.plan.length > 0);
  if (pendingOrApplied.length === 0) {
    return `${prefix}No changes: the backlog in ${summary.backlogDir} is already up to date.`;
  }

  const lines: string[] = [`${prefix}Backlog migration (${summary.backlogDir})`];
  for (const res of pendingOrApplied) {
    const sha = res.commitSha ? ` [commit ${res.commitSha.slice(0, 7)}]` : '';
    lines.push(`\n• ${res.id}: ${res.description}${sha}`);
    for (const step of res.plan) {
      lines.push(`  - ${step}`);
    }
    if (res.pushSkippedReason) {
      lines.push(`  - Remote push skipped (${res.pushSkippedReason}).`);
    } else if (res.pushedRemote) {
      lines.push(
        `  - Push of loomwork completed${res.deletedLegacyRemote ? ' and the remote backlog branch deleted' : ''}.`,
      );
    }
    if (res.diff) {
      lines.push('', res.diff);
    }
  }
  return lines.join('\n');
}

export function formatTestRunResult(result: TestRunResult): string {
  return formatDomainTestRunResult(result);
}

export function formatVerifyResult(result: VerifyContractResult): string {
  const fm = result.ticket.frontmatter;
  const sha = result.commitSha ? ` [commit ${result.commitSha.slice(0, 7)}]` : '';
  const statusLabel = result.ok ? 'OK' : result.contractOk ? 'FAILED' : 'FLAGGED';
  const redSummary = result.resolvedRedCommit
    ? `red ${result.resolvedRedCommit.slice(0, 7)}${
        result.rebased && result.redCommit
          ? ` ← rebased from ${result.redCommit.slice(0, 7)} via patch-id`
          : ''
      }`
    : `no red commit${result.policy ? `, policy ${result.policy}` : ''}`;
  const lines = [`${fm.id}: verify ${statusLabel} (${redSummary})${sha}`];
  for (const file of result.files) {
    if (file.status === 'ok') {
      lines.push(`  ✓ ${file.file}: ok`);
    } else if (file.status === 'unlocked') {
      lines.push(`  ○ ${file.file}: unlocked (${file.unlockReason ?? 'approved'})`);
    } else {
      const detail = file.findings.map((f) => `[${f.rule}] ${f.message}`).join('; ');
      lines.push(`  ✗ ${file.file}: ${detail}`);
    }
  }
  for (const entry of result.evidence) {
    const icon = entry.ok ? '✓' : '✗';
    const label = entry.ok ? 'pass' : 'fail';
    lines.push(
      `  ${icon} ${entry.command}: ${label} (${formatRunDuration(entry.durationMs)}) · ${entry.logPath}`,
    );
  }
  return lines.join('\n');
}

export function formatSyncInitResult(result: SyncInitResult): string {
  const prefix = result.dryRun ? '[DRY-RUN] ' : '';
  const lines = [
    `${prefix}GitHub Projects initialization (${result.owner}/${result.repo})`,
    `Project v2 "${result.projectTitle}": ${
      result.projectId
        ? `#${result.projectNumber ?? '?'} (${result.projectId})${result.createdProject ? ' [created]' : ' [existing]'}`
        : 'will be created when run without --dry-run'
    }`,
    `Linked repository: ${result.linkedRepository ? (result.dryRun ? 'will be linked' : 'linked now') : 'already linked'}`,
    `Fields created: ${result.createdFields.length > 0 ? result.createdFields.join(', ') : 'none'}`,
    `Fields updated: ${result.updatedFields.length > 0 ? result.updatedFields.join(', ') : 'none'}`,
    `Labels created: ${result.createdLabels.length > 0 ? result.createdLabels.join(', ') : 'none'}`,
    `Labels updated: ${result.updatedLabels.length > 0 ? result.updatedLabels.join(', ') : 'none'}`,
    `Milestones created: ${result.createdMilestones.length > 0 ? result.createdMilestones.join(', ') : 'none'}`,
    `Milestones updated: ${result.updatedMilestones.length > 0 ? result.updatedMilestones.join(', ') : 'none'}`,
    `loomwork.yaml: ${result.configUpdated ? (result.dryRun ? 'will be updated' : 'updated') : 'no changes'}${result.commitSha ? ` [commit ${result.commitSha.slice(0, 7)}]` : ''}`,
  ];
  return lines.join('\n');
}

export function formatSyncResult(result: SyncResult): string {
  if (result.coalesced) {
    return `GitHub sync (${result.owner}/${result.repo}): a sync is already running (.sync.lock); request recorded in .sync-requested.`;
  }
  const prefix = result.dryRun ? '[DRY-RUN] ' : '';
  const extraSuffix = result.extraPasses > 0 ? ` (extra passes: ${result.extraPasses})` : '';
  const lines: string[] = [
    `${prefix}GitHub sync (${result.owner}/${result.repo})${extraSuffix}`,
    `Project v2: ${
      result.projectInitialized && result.projectId
        ? `#${result.projectNumber ?? '?'} (${result.projectId})`
        : 'not initialized (run sync --init)'
    }`,
    `Summary: done=${result.transitionedToDone.length} | created=${result.createdIssues.length} | updated=${result.updatedIssues.length} | closed=${result.closedIssues.length} | reopened=${result.reopenedIssues.length} | items+=${result.addedProjectItems.length} | fields=${result.updatedProjectItems.length} | refs=${result.savedTicketRefs.length} | unchanged=${result.unchangedCount} | skipped proposals=${result.skippedProposals.length}`,
  ];

  if (result.commitSha) {
    lines.push(`Commit on backlog: ${result.commitSha.slice(0, 7)}`);
  }

  if (result.skippedProposals.length > 0) {
    lines.push(`Skipped proposals: ${result.skippedProposals.join(', ')}`);
  }

  if (result.warnings.length > 0) {
    lines.push('Warnings:');
    for (const warning of result.warnings) {
      lines.push(`  - ${warning}`);
    }
  }

  if (result.actions.length === 0) {
    lines.push('Actions: none (everything is in sync).');
  } else {
    lines.push('Actions:');
    for (const action of result.actions) {
      lines.push(`  - [${action.ticketId}] ${action.summary}`);
    }
  }

  return lines.join('\n');
}
