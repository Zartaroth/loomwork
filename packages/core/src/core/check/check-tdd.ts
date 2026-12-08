import { resolveTicketTddPolicy } from '../domain/tdd.ts';
import type { BacklogConfig, TicketFrontmatter } from '../domain/types.ts';
import type { CheckIssue } from './check.ts';

/**
 * Validates the consistency of the `tdd` field of a ticket and warns if an `in-review` ticket
 * with `required` policy has no recorded `red` commit (§9.3).
 */
export function validateTicketTdd(
  fm: TicketFrontmatter,
  config: BacklogConfig | null,
): { issues: CheckIssue[]; warnings: CheckIssue[] } {
  const issues: CheckIssue[] = [];
  const warnings: CheckIssue[] = [];

  if (
    config &&
    fm.status === 'in-review' &&
    resolveTicketTddPolicy(fm.type, fm.size, config) === 'required' &&
    !fm.tdd?.red
  ) {
    warnings.push({
      ticketId: fm.id,
      code: 'TDD_MISSING_RED',
      message: `${fm.id}: is in "in-review" with TDD policy "required" but has no recorded red commit.`,
    });
  }

  if (fm.tdd?.unlocks) {
    for (const unlock of fm.tdd.unlocks) {
      if (!fm.tdd.tests.includes(unlock.file)) {
        issues.push({
          ticketId: fm.id,
          code: 'INVALID_TDD',
          message: `${fm.id}: tdd.unlocks references "${unlock.file}", which is not in tdd.tests.`,
        });
      }
    }
  }

  return { issues, warnings };
}
