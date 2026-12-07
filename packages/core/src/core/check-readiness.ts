import { evaluateDefinitionOfReady } from '../domain/readiness.ts';
import type { BacklogConfig, Ticket, TicketId } from '../domain/types.ts';
import { formatWipViolation, summarizeWip } from '../domain/wip.ts';
import type { CheckIssue } from './check.ts';

/**
 * Avisos (no errores) de la Definition of Ready y del WIP, para no romper backlogs que ya
 * existían antes de LW-0007: un ticket en `ready` que no cumple la DoR y límites WIP superados.
 * Las dependencias sin terminar ya son un error (`UNMET_READY_DEPENDENCY`) y no se repiten.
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
