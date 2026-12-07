import {
  SECTION_HEADINGS,
  inspectTicketSections,
  parseLogEntries,
  parsePlanTasks,
} from '../domain/sections.ts';
import type { Ticket } from '../domain/types.ts';
import type { CheckIssue } from './check.ts';

const FRONTMATTER_BODY_REGEX = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n([\s\S]*))?$/;

/**
 * Valida la presencia y orden de las cuatro secciones canónicas, los ids del Plan,
 * el formato de las entradas de Log y emite aviso si un ticket `done` tiene tareas abiertas.
 */
export function validateTicketSectionsAndContent(
  ticket: Ticket,
  rawFileContent: string,
): { issues: CheckIssue[]; warnings: CheckIssue[] } {
  const issues: CheckIssue[] = [];
  const warnings: CheckIssue[] = [];
  const id = ticket.frontmatter.id;

  const rawBodyMatch = FRONTMATTER_BODY_REGEX.exec(rawFileContent.replace(/\r\n/g, '\n'));
  const rawBody = rawBodyMatch?.[1] ?? '';
  const inspection = inspectTicketSections(rawBody);

  if (!inspection.hasAllCanonicalHeadings) {
    const parts: string[] = [];
    if (inspection.missingHeadings.length > 0) {
      parts.push(`faltan ${inspection.missingHeadings.map((h) => SECTION_HEADINGS[h]).join(', ')}`);
    }
    if (inspection.duplicateHeadings.length > 0) {
      parts.push(
        `duplicadas ${inspection.duplicateHeadings.map((h) => SECTION_HEADINGS[h]).join(', ')}`,
      );
    }
    if (inspection.outOfOrder) {
      parts.push('orden distinto a ## Spec, ## Plan, ## Log, ## Report');
    }
    issues.push({
      ticketId: id,
      code: 'INVALID_SECTIONS',
      message: `${id}: secciones inválidas (${parts.join('; ')}).`,
    });
  }

  const planResult = parsePlanTasks(ticket.sections.plan);
  for (const err of planResult.errors) {
    issues.push({
      ticketId: id,
      code: 'INVALID_PLAN',
      message: `${id}: ${err}`,
    });
  }

  const logResult = parseLogEntries(ticket.sections.log);
  for (const err of logResult.errors) {
    issues.push({
      ticketId: id,
      code: 'INVALID_LOG',
      message: `${id}: ${err}`,
    });
  }

  if (ticket.frontmatter.status === 'done') {
    const uncheckedCount = planResult.tasks.filter((taskItem) => !taskItem.done).length;
    if (uncheckedCount > 0) {
      warnings.push({
        ticketId: id,
        code: 'DONE_WITH_UNCHECKED_TASKS',
        message: `${id}: está en "done" pero tiene ${uncheckedCount} tarea(s) sin marcar en Plan.`,
      });
    }
  }

  return { issues, warnings };
}
