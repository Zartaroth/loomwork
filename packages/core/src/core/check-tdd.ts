import { resolveTicketTddPolicy } from '../domain/tdd.ts';
import type { BacklogConfig, TicketFrontmatter } from '../domain/types.ts';
import type { CheckIssue } from './check.ts';

/**
 * Valida la coherencia del campo `tdd` de un ticket y avisa si un ticket `in-review`
 * con política `required` no tiene commit `red` registrado (§9.3).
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
      message: `${fm.id}: está en "in-review" con política TDD "required" pero no tiene commit red registrado.`,
    });
  }

  if (fm.tdd?.unlocks) {
    for (const unlock of fm.tdd.unlocks) {
      if (!fm.tdd.tests.includes(unlock.file)) {
        issues.push({
          ticketId: fm.id,
          code: 'INVALID_TDD',
          message: `${fm.id}: tdd.unlocks referencia "${unlock.file}", que no está en tdd.tests.`,
        });
      }
    }
  }

  return { issues, warnings };
}
