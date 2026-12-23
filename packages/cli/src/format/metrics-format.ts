import type { DurationStats, FlowMetrics, GroupMetrics } from '@loomwork/core';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** `3d 4h`, `6h`, `45m`; `-` when there is nothing to measure. */
export function formatDuration(ms: number | null): string {
  if (ms === null) return '-';
  if (ms < MINUTE) return '0m';
  if (ms < HOUR) return `${Math.round(ms / MINUTE)}m`;
  if (ms < DAY) return `${Math.round(ms / HOUR)}h`;
  const days = Math.floor(ms / DAY);
  const hours = Math.round((ms - days * DAY) / HOUR);
  return hours === 0 ? `${days}d` : `${days}d ${hours}h`;
}

function stats(value: DurationStats): string {
  return value.count === 0
    ? '-'
    : `${formatDuration(value.medianMs)} / ${formatDuration(value.p85Ms)}`;
}

function row(group: GroupMetrics): string[] {
  return [
    group.key,
    String(group.tickets),
    String(group.done),
    stats(group.leadTime),
    stats(group.cycleTime),
    group.reviewRounds.average.toFixed(2),
    String(group.planRejections),
    formatDuration(group.blockedMs === 0 ? null : group.blockedMs),
  ];
}

function table(header: readonly string[], rows: readonly string[][]): string[] {
  const widths = header.map((title, col) =>
    Math.max(title.length, ...rows.map((cells) => (cells[col] ?? '').length)),
  );
  const render = (cells: readonly string[]) =>
    cells
      .map((cell, col) => cell.padEnd(widths[col] ?? 0))
      .join('  ')
      .trimEnd();
  return [render(header), ...rows.map(render)];
}

/** Compact terminal table of the flow metrics: one row per group, then the totals and throughput. */
export function formatMetrics(metrics: FlowMetrics): string {
  const since = metrics.since === null ? '' : `, since ${metrics.since.slice(0, 10)}`;
  const title = `Flow metrics by ${metrics.group}${since}`;
  const header = [
    metrics.group,
    'tickets',
    'done',
    'lead med/p85',
    'cycle med/p85',
    'reviews/ticket',
    'plan rejections',
    'blocked',
  ];
  const lines = [
    title,
    '='.repeat(title.length),
    ...table(header, [...metrics.groups.map(row), row({ ...metrics.totals, key: 'all' })]),
    '',
    'Throughput (done per week, Monday UTC)',
  ];
  if (metrics.throughput.length === 0) {
    lines.push('  none');
  }
  for (const week of metrics.throughput) {
    lines.push(`  ${week.week}  ${week.done}`);
  }
  lines.push('', `Discarded (left out): ${metrics.discarded}`);
  return lines.join('\n');
}
