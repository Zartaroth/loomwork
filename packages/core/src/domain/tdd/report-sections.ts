import { normalizeContent, updateFenceState } from '../shared/index.ts';
import type { TddPolicyValue } from './tdd-types.ts';
import type { ContractFileResult } from './test-contract.ts';

function escapeTableCell(value: string): string {
  return value
    .replace(/\|/g, '\\|')
    .replace(/\r?\n+/g, ' ')
    .trim();
}

export interface RenderTestContractOptions {
  rebasedFrom?: string;
  rebasedTo?: string;
  noRedPolicy?: TddPolicyValue;
}

/**
 * Renders the `### Test contract` subsection for `## Report`.
 */
export function renderTestContractSection(
  results: readonly ContractFileResult[],
  options: RenderTestContractOptions = {},
): string {
  const lines: string[] = ['### Test contract', ''];
  if (options.noRedPolicy) {
    lines.push(`Test contract: no red commit (policy ${options.noRedPolicy})`);
    return lines.join('\n');
  }
  if (options.rebasedFrom && options.rebasedTo) {
    lines.push(
      `Red commit \`${options.rebasedFrom.slice(0, 7)}\` was rebased to \`${options.rebasedTo.slice(0, 7)}\` (matched by git patch-id).`,
      '',
    );
  }
  lines.push('| File | Status | Findings |', '| --- | --- | --- |');
  for (const row of results) {
    let findingsText = '—';
    if (row.status === 'unlocked') {
      findingsText = `unlocked (${row.unlockReason ?? 'approved'})`;
    } else if (row.findings.length > 0) {
      findingsText = row.findings.map((f) => `[${f.rule}] ${f.message}`).join('; ');
    }
    lines.push(
      `| \`${escapeTableCell(row.file)}\` | ${row.status} | ${escapeTableCell(findingsText)} |`,
    );
  }
  return lines.join('\n');
}

function findReportSubsectionRange(
  lines: readonly string[],
  subsectionHeading: string,
): { startIdx: number; endIdx: number } | null {
  const targetKey = subsectionHeading.trim().toLowerCase();
  let fence: { char: '`' | '~'; length: number } | null = null;
  let startIdx = -1;
  let endIdx = lines.length;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = (lines[i] ?? '').trim();
    const nextFence = updateFenceState(trimmed, fence);
    if (nextFence !== fence) {
      fence = nextFence;
      continue;
    }
    if (fence) {
      continue;
    }
    if (startIdx === -1) {
      if (trimmed.toLowerCase() === targetKey) {
        startIdx = i;
      }
    } else if (/^#{1,3}\s/.test(trimmed)) {
      endIdx = i;
      break;
    }
  }

  return startIdx === -1 ? null : { startIdx, endIdx };
}

/**
 * Extracts a full `### <title>` subsection from `## Report`, or `null` if it does not exist.
 */
export function extractReportSubsection(
  reportMarkdown: string,
  subsectionHeading: string,
): string | null {
  const existing = normalizeContent(reportMarkdown);
  if (existing.length === 0) {
    return null;
  }
  const lines = existing.split('\n');
  const range = findReportSubsectionRange(lines, subsectionHeading);
  if (!range) {
    return null;
  }
  return normalizeContent(lines.slice(range.startIdx, range.endIdx).join('\n'));
}

/**
 * Inserts or replaces a `### <title>` subsection inside `## Report`, keeping the rest of the content.
 */
export function upsertReportSubsection(
  reportMarkdown: string,
  subsectionHeading: string,
  sectionBlock: string,
): string {
  const existing = normalizeContent(reportMarkdown);
  const block = normalizeContent(sectionBlock);
  if (existing.length === 0) {
    return block;
  }

  const lines = existing.split('\n');
  const range = findReportSubsectionRange(lines, subsectionHeading);
  if (!range) {
    return `${existing}\n\n${block}`;
  }

  const before = normalizeContent(lines.slice(0, range.startIdx).join('\n'));
  const after = normalizeContent(lines.slice(range.endIdx).join('\n'));
  return [before, block, after].filter((part) => part.length > 0).join('\n\n');
}
