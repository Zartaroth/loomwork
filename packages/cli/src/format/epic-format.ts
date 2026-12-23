import {
  TICKET_STATUSES,
  type EpicDetail,
  type EpicListEntry,
  type EpicMutationResult,
} from '@loomwork/core';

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
