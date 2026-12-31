import type { CheckResult, ResolvedTools, SyncResult } from '@loomwork/agents';
import type { RosterGap } from './roster-gaps.ts';
import { writeStderr, writeStdout } from '../../format/index.ts';

const SYNC_SECTIONS = [
  ['created', 'created'],
  ['updated', 'updated'],
  ['removed', 'removed'],
  ['overwritten', 'overwritten'],
  ['kept', 'kept (project file imports AGENTS.md)'],
  ['conflicts', 'conflict (no generated header; use --force to overwrite)'],
] as const;

const CHECK_SECTIONS = [
  ['missing', 'missing'],
  ['drifted', 'drifted (edited by hand)'],
  ['stale', 'stale (no selected tool produces it)'],
  ['conflicts', 'conflict (exists without the generated header)'],
] as const;

export function warnUnknownTools(selection: ResolvedTools): void {
  for (const tool of selection.unknown) {
    writeStderr(`! unknown tool "${tool}": skipped`);
  }
}

export function printSyncReport(
  result: SyncResult,
  tools: readonly string[],
  dryRun: boolean,
): void {
  const prefix = dryRun ? '[dry run] ' : '';
  writeStdout(`${prefix}agents sync for: ${tools.length > 0 ? tools.join(', ') : '(no tools)'}`);
  for (const [key, label] of SYNC_SECTIONS) {
    for (const file of result[key]) {
      writeStdout(`  ${label}: ${file}`);
    }
  }
  writeStdout(
    `${prefix}${result.created.length} created, ${result.updated.length} updated, ${result.removed.length} removed, ${result.unchanged.length} unchanged`,
  );
}

export function printCheckReport(
  result: CheckResult,
  tools: readonly string[],
  gaps: readonly RosterGap[],
): void {
  if (result.ok) {
    writeStdout(`agents check: up to date (${tools.join(', ') || 'no tools'})`);
    return;
  }
  writeStdout('agents check: generated files are out of sync; run `loomwork agents sync`');
  for (const gap of gaps) {
    writeStdout(
      `  role "${gap.role}" uses ${gap.tool}, which has no generated files: run \`loomwork agents sync\``,
    );
  }
  for (const [key, label] of CHECK_SECTIONS) {
    for (const file of result[key]) {
      writeStdout(`  ${label}: ${file}`);
    }
  }
}
