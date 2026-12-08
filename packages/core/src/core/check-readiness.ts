import { evaluateDefinitionOfReady } from '../domain/readiness.ts';
import type { BacklogConfig, Ticket, TicketId } from '../domain/types.ts';
import { formatWipViolation, summarizeWip } from '../domain/wip.ts';
import type { CheckIssue } from './check.ts';

/**
 * Warnings (not errors) about the Definition of Ready and WIP, so backlogs that already
 * existed before LW-0007 are not broken: a ticket in `ready` that does not meet the DoR, and exceeded WIP limits.
 * Unfinished dependencies are already an error (`UNMET_READY_DEPENDENCY`) and are not repeated.
 */
export function readinessWarnings(
  ticketsById: ReadonlyMap<TicketId, Ticket>,
  config: BacklogConfig,
): CheckIssue[] {
  const warnings: CheckIssue[] = [];
  const byId = new Map([...ticketsById].map(([id, t]) => [id, t.frontmatter]));
  for (const ticket of ticketsById.values()) {
    if (ticket.frontmatter.status !== 'ready') continue;
    const report = evaluateDefinitionOfReady(
      ticket.frontmatter,
      ticket.sections.spec,
      config,
      byId,
    );
    const failed = report.rules.filter((r) => !r.ok && r.id !== 'deps');
    if (failed.length > 0) {
      warnings.push({
        ticketId: ticket.frontmatter.id,
        code: 'DOR_NOT_MET',
        message: `${ticket.frontmatter.id}: is in "ready" but fails the Definition of Ready: ${failed
          .map((r) => `[${r.id}] ${r.message}`)
          .join(' ')}`,
      });
    }
  }
  for (const violation of summarizeWip(byId.values(), config).over) {
    warnings.push({
      ticketId: null,
      code: 'WIP_OVER_LIMIT',
      message: formatWipViolation(violation),
    });
  }
  return warnings;
}
