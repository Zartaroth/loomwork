import type {
  ActorContext,
  BoardSummary,
  CheckResult,
  DorReport,
  EpicDetail,
  EpicId,
  EpicListEntry,
  EpicMutationResult,
  InitBacklogResult,
  MigrateSummary,
  MutationResult,
  SyncInitResult,
  SyncResult,
  TestRunResult,
  Ticket,
  TicketCriticality,
  TicketFrontmatter,
  VerifyContractResult,
} from '@loomwork/core';
import { getFieldLabels } from '@loomwork/core';
import {
  TICKET_STATUSES,
  formatRunDuration,
  formatTestRunResult as formatDomainTestRunResult,
  getTddRedSha,
  parsePlanTasks,
} from '@loomwork/core';

export function writeStdout(text: string): void {
  process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
}

export function writeStderr(text: string): void {
  process.stderr.write(text.endsWith('\n') ? text : `${text}\n`);
}

export function printJson(payload: unknown): void {
  writeStdout(JSON.stringify(payload, null, 2));
}

export function formatTicketRow(ticket: TicketFrontmatter): string {
  const epic = ticket.epic ? `  ${ticket.epic}` : '';
  const phase = ticket.phase === null ? '-' : `F${ticket.phase}`;
  const areas = ticket.area.length > 0 ? ticket.area.join(',') : '-';
  const pr = ticket.pr !== null ? ` #${ticket.pr}` : '';
  return `${ticket.id}  [${ticket.status}]${epic}  ${phase}  ${ticket.priority}  ${ticket.role}  (${areas})${pr}  ${ticket.title}`;
}

export function formatTicketDetail(
  ticket: Ticket,
  epicSummary?: { id: EpicId; title: string } | null,
  criticality?: TicketCriticality | null,
  language?: string | null,
): string {
  const fm = ticket.frontmatter;
  const L = getFieldLabels(language);
  const epicLabel = fm.epic
    ? `${fm.epic} — ${epicSummary ? epicSummary.title : L.notFound}`
    : L.none;
  const criticalLine = criticality?.critical
    ? `${L.critical}: yes (${criticality.source === 'ticket-override' ? 'critical: true field' : `critical area: ${criticality.matchedAreas.join(', ')}`})`
    : fm.critical === false && (criticality?.matchedAreas.length ?? 0) > 0
      ? `${L.critical}: no (critical: false overrides ${criticality!.matchedAreas.join(', ')})`
      : null;
  const tddRedLine = fm.tdd
    ? (() => {
        const redSha = getTddRedSha(fm.tdd.red).slice(0, 7);
        const redAuthor =
          typeof fm.tdd.red === 'string'
            ? ''
            : ` ${L.by} ${fm.tdd.red.by}${fm.tdd.red.dispatch ? ` (${fm.tdd.red.dispatch})` : ''}`;
        const verifyLabel = fm.tdd.verified
          ? `${fm.tdd.verified.ok ? 'ok' : 'flagged'} (${fm.tdd.verified.at})`
          : 'pending';
        return `TDD: red ${redSha}${redAuthor} (${fm.tdd.tests.length} test(s)) | verify: ${verifyLabel}`;
      })()
    : null;
  const lines: string[] = [
    `${fm.id}: ${fm.title}`,
    `${L.status}: ${fm.status} | ${L.type}: ${fm.type} | ${L.phase}: ${fm.phase ?? L.noPhase} | ${L.size}: ${fm.size} | ${L.priority}: ${fm.priority}`,
    `${L.epic}: ${epicLabel}`,
    `${L.role}: ${fm.role} | ${L.area}: ${fm.area.length > 0 ? fm.area.join(', ') : L.none}`,
    ...(criticalLine ? [criticalLine] : []),
    `${L.dependencies}: ${fm.deps.length > 0 ? fm.deps.join(', ') : L.none} | ${L.parent}: ${fm.parent ?? L.none}`,
    `${L.assignee}: ${fm.assignee ? `${fm.assignee.dispatch ?? '-'} (session ${fm.assignee.session ?? '-'}${fm.assignee.worktree ? `, worktree ${fm.assignee.worktree}` : ''})` : L.unassigned}`,
    `${L.branch}: ${fm.branch ?? '-'} | ${L.pr}: ${fm.pr ?? '-'}`,
    ...(tddRedLine ? [tddRedLine] : []),
    `${L.created}: ${fm.created.at} ${L.by} ${fm.created.by}`,
    '',
    `${L.history}:`,
    ...fm.history.map((h) => {
      const arrow = h.from && h.to ? ` ${h.from} → ${h.to}` : h.to ? ` → ${h.to}` : '';
      const reason = h.reason ? ` (${h.reason})` : '';
      const pr = h.pr ? ` [PR #${h.pr}]` : '';
      return `  - ${h.at} [${h.by}] ${h.action}${arrow}${pr}${reason}`;
    }),
  ];

  lines.push('', '--- Spec ---');
  if (ticket.sections.spec.trim().length > 0) {
    lines.push(ticket.sections.spec.trimEnd());
  }

  const planStats = parsePlanTasks(ticket.sections.plan).stats;
  const planHeader =
    planStats.total > 0 ? `--- Plan (${planStats.done}/${planStats.total}) ---` : '--- Plan ---';
  lines.push('', planHeader);
  if (ticket.sections.plan.trim().length > 0) {
    lines.push(ticket.sections.plan.trimEnd());
  }

  lines.push('', '--- Log ---');
  if (ticket.sections.log.trim().length > 0) {
    lines.push(ticket.sections.log.trimEnd());
  }

  lines.push('', '--- Report ---');
  if (ticket.sections.report.trim().length > 0) {
    lines.push(ticket.sections.report.trimEnd());
  }

  return lines.join('\n');
}

export function formatBoard(summary: BoardSummary, language?: string | null): string {
  const L = getFieldLabels(language);
  const header =
    summary.phase === 'all'
      ? `${L.fullBoard} (${summary.total} tickets)`
      : `${L.boardPhase} ${summary.phase} (${summary.total} tickets)`;
  const lines = [
    header,
    '='.repeat(header.length),
    `${L.wip} ${summary.wip.active}/${summary.wip.maxActive} (max ${summary.wip.maxActivePerActor} per actor)`,
  ];
  for (const over of summary.wip.over) {
    lines.push(
      `  ! ${L.overLimit} ${over.limit}${over.actorKey ? ` for ${over.actorKey}` : ''}: ${over.active.join(', ')}`,
    );
  }

  for (const col of summary.columns) {
    lines.push(`\n${col.label} (${col.count})`);
    if (col.tickets.length === 0) {
      lines.push(`  ${L.empty}`);
    } else {
      for (const ticket of col.tickets) {
        lines.push(`  - ${formatTicketRow(ticket)}`);
      }
    }
  }
  return lines.join('\n');
}

export function formatDorReport(report: DorReport): string {
  const failed = report.rules.filter((r) => !r.ok).length;
  const criticalTag = report.critical ? ' [CRITICAL]' : '';
  const header = report.ready
    ? `${report.ticketId}: meets the Definition of Ready.${criticalTag}`
    : `${report.ticketId}: fails the Definition of Ready (${failed} rule(s)).${criticalTag}`;
  const criticalLines = report.critical
    ? [`  ! critical: ${report.criticalReason ?? 'Critical ticket'} (requires separate tester)`]
    : report.criticalReason
      ? [`  · critical: ${report.criticalReason}`]
      : [];
  return [
    header,
    ...criticalLines,
    ...report.rules.map((r) => `  ${r.ok ? '✓' : '✗'} ${r.id}: ${r.message}`),
  ].join('\n');
}

export function formatCheck(result: CheckResult): string {
  const warningLines =
    result.warnings.length > 0
      ? [
          `Avisos (${result.warnings.length}):`,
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
    `Regla: ${actor.rule}`,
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
      lines.push(`  - Push remoto omitido (${res.pushSkippedReason}).`);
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

export function formatMutationResult(result: MutationResult, verb: string): string {
  const fm = result.ticket.frontmatter;
  const sha = result.commitSha ? ` [commit ${result.commitSha.slice(0, 7)}]` : '';
  return `${fm.id}: ${verb} (${fm.status})${sha}`;
}

export function formatTestRunResult(result: TestRunResult): string {
  return formatDomainTestRunResult(result);
}

export function formatVerifyResult(result: VerifyContractResult): string {
  const fm = result.ticket.frontmatter;
  const sha = result.commitSha ? ` [commit ${result.commitSha.slice(0, 7)}]` : '';
  const statusLabel = result.ok ? 'OK' : result.contractOk ? 'FAILED' : 'FLAGGED';
  const lines = [
    `${fm.id}: verify ${statusLabel} (red ${result.resolvedRedCommit.slice(0, 7)}${
      result.rebased ? ` ← rebased from ${result.redCommit.slice(0, 7)} via patch-id` : ''
    })${sha}`,
  ];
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

export function formatEpicMutationResult(result: EpicMutationResult, verb: string): string {
  const fm = result.epic.frontmatter;
  const sha = result.commitSha ? ` [commit ${result.commitSha.slice(0, 7)}]` : '';
  return `${fm.id}: ${verb} (${fm.status})${sha}`;
}

export function formatEpicRow(entry: EpicListEntry): string {
  const fm = entry.epic.frontmatter;
  const phase = fm.phase === undefined || fm.phase === null ? '-' : `F${fm.phase}`;
  return `${fm.id}  [${fm.status}]  ${phase}  ${entry.progress.done}/${entry.progress.total}  ${fm.title}`;
}

export function formatEpicDetail(detail: EpicDetail): string {
  const fm = detail.epic.frontmatter;
  const lines: string[] = [
    `${fm.id}: ${fm.title}`,
    `Status: ${fm.status} | Phase: ${fm.phase ?? 'no phase'} | Progress: ${detail.progress.done}/${detail.progress.total}`,
    `SDD: ${fm.sdd ?? '-'}`,
    `Created: ${fm.created.at} by ${fm.created.by}`,
    '',
    'History:',
    ...fm.history.map((h) => {
      const arrow = h.from && h.to ? ` ${h.from} → ${h.to}` : h.to ? ` → ${h.to}` : '';
      const reason = h.reason ? ` (${h.reason})` : '';
      return `  - ${h.at} [${h.by}] ${h.action}${arrow}${reason}`;
    }),
    '',
    'Tickets by status:',
  ];

  let hasTickets = false;
  for (const status of TICKET_STATUSES) {
    const items = detail.ticketsByStatus[status];
    if (items.length > 0) {
      hasTickets = true;
      lines.push(`  ${status} (${items.length}):`);
      for (const t of items) {
        lines.push(`    - ${t.id}  ${t.title}`);
      }
    }
  }
  if (!hasTickets) {
    lines.push('  (no tickets)');
  }

  lines.push('', '--- Description ---');
  if (detail.epic.body.trim().length > 0) {
    lines.push(detail.epic.body.trimEnd());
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
  const extraSuffix = result.extraPasses > 0 ? ` (pasadas extra: ${result.extraPasses})` : '';
  const lines: string[] = [
    `${prefix}GitHub sync (${result.owner}/${result.repo})${extraSuffix}`,
    `Project v2: ${
      result.projectInitialized && result.projectId
        ? `#${result.projectNumber ?? '?'} (${result.projectId})`
        : 'not initialized (run sync --init)'
    }`,
    `Summary: done=${result.transitionedToDone.length} | created=${result.createdIssues.length} | updated=${result.updatedIssues.length} | closed=${result.closedIssues.length} | reabiertos=${result.reopenedIssues.length} | items+=${result.addedProjectItems.length} | campos=${result.updatedProjectItems.length} | refs=${result.savedTicketRefs.length} | sin cambios=${result.unchangedCount} | propuestas omitidas=${result.skippedProposals.length}`,
  ];

  if (result.commitSha) {
    lines.push(`Commit on backlog: ${result.commitSha.slice(0, 7)}`);
  }

  if (result.skippedProposals.length > 0) {
    lines.push(`Skipped proposals: ${result.skippedProposals.join(', ')}`);
  }

  if (result.warnings.length > 0) {
    lines.push('Avisos:');
    for (const warning of result.warnings) {
      lines.push(`  - ${warning}`);
    }
  }

  if (result.actions.length === 0) {
    lines.push('Actions: none (everything is in sync).');
  } else {
    lines.push('Acciones:');
    for (const action of result.actions) {
      lines.push(`  - [${action.ticketId}] ${action.summary}`);
    }
  }

  return lines.join('\n');
}
