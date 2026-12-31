import type { RosterEntry } from '@loomwork/core';

/** `tool (model, effort)` with only the parts that exist. */
export function describeEntry(entry: {
  readonly tool: string;
  readonly model?: string;
  readonly effort?: string;
}): string {
  const details = [entry.model, entry.effort].filter((part) => part !== undefined);
  return details.length === 0 ? entry.tool : `${entry.tool} (${details.join(', ')})`;
}

/** The roster as an aligned table: role, tool, model, effort and the number of substitutes. */
export function formatRosterTable(roster: Readonly<Record<string, RosterEntry>>): string[] {
  const rows = Object.entries(roster).map(([role, entry]) => [
    role,
    entry.tool,
    entry.model ?? '-',
    entry.effort ?? '-',
    entry.fallback === undefined ? '' : `${entry.fallback.length} substitute(s)`,
  ]);
  const header = ['role', 'tool', 'model', 'effort', 'fallback'];
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => (row[column] ?? '').length)),
  );
  const render = (row: readonly string[]): string =>
    row
      .map((cell, column) => cell.padEnd(widths[column] ?? 0))
      .join('  ')
      .trimEnd();
  return [render(header), ...rows.map(render)];
}
