import type { TicketId } from '@loomwork/core';
import type { TicketsPort } from '../types.ts';
import type { GhIssue } from './gh-issues.ts';

/** Said in the prompt and in the summary: what approving an import does on GitHub. */
export const IMPORT_NOTE =
  "Imported issues are proposals and GitHub is not touched yet. When you approve one, it is linked to its original issue and the sync will prefix that issue's title with [ID] (the ticket id) and manage its labels.";

function buildSpec(issue: GhIssue): string {
  return [
    '## Imported from GitHub',
    '',
    `Original issue: ${issue.url}`,
    ...(issue.labels.length > 0 ? ['', `Labels: ${issue.labels.join(', ')}`] : []),
    '',
    issue.body.trim() === '' ? '(The original issue has no description.)' : issue.body.trim(),
  ].join('\n');
}

export interface ImportOutcome {
  readonly imported: Array<{ id: string; issue: number }>;
  readonly errors: string[];
}

/**
 * Every issue becomes a `proposed` ticket under `parent`. The proposal only remembers where it
 * came from (`importedFrom`): approving it links the issue, rejecting it leaves GitHub alone.
 */
export async function importIssues(
  tickets: TicketsPort,
  parent: TicketId,
  issues: readonly GhIssue[],
): Promise<ImportOutcome> {
  const outcome: ImportOutcome = { imported: [], errors: [] };
  for (const issue of issues) {
    try {
      const created = await tickets.propose({
        parent,
        type: issue.labels.some((label) => /bug/i.test(label)) ? 'bug' : 'feature',
        title: issue.title.trim() === '' ? `Issue #${issue.number}` : issue.title.trim(),
        spec: buildSpec(issue),
        importedFrom: { issue: issue.number, url: issue.url },
      });
      outcome.imported.push({ id: created.id, issue: issue.number });
    } catch (error) {
      outcome.errors.push(
        `Issue #${issue.number} was not imported: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return outcome;
}
