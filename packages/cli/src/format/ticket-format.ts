import type {
  BoardSummary,
  DorReport,
  EpicId,
  MutationResult,
  Ticket,
  TicketCriticality,
  TicketFrontmatter,
} from '@loomwork/core';
import { getFieldLabels, getTddRedSha, parsePlanTasks } from '@loomwork/core';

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

export function formatMutationResult(result: MutationResult, verb: string): string {
  const fm = result.ticket.frontmatter;
  const sha = result.commitSha ? ` [commit ${result.commitSha.slice(0, 7)}]` : '';
  return `${fm.id}: ${verb} (${fm.status})${sha}`;
}
