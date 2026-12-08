import { parseTicket } from '../domain/codec.ts';
import { BacklogError } from '../domain/errors.ts';
import { validateTicketAgainstConfig } from '../domain/config-rules.ts';
import { validateTicketTdd } from './check-tdd.ts';
import { readinessWarnings } from './check-readiness.ts';
import type { BacklogConfig, Ticket, TicketId } from '../domain/types.ts';
import { validateHistory } from './check-history.ts';
import { readNextIdNumber } from '../infra/id-allocator.ts';
import { listTicketFiles, readBacklogConfig } from '../infra/storage.ts';
import { validateEpicsInCheck } from './check-epics.ts';
import { validateTicketSectionsAndContent } from './check-sections.ts';

export interface CheckIssue {
  ticketId: string | null;
  epicId?: string | null;
  code:
    | 'INVALID_CONFIG'
    | 'INVALID_NEXT_ID'
    | 'INVALID_TICKET'
    | 'DUPLICATE_ID'
    | 'FILENAME_MISMATCH'
    | 'MISSING_DEPENDENCY'
    | 'SELF_DEPENDENCY'
    | 'DEPENDENCY_CYCLE'
    | 'UNMET_READY_DEPENDENCY'
    | 'MISSING_PARENT'
    | 'INVALID_HISTORY'
    | 'INVALID_SECTIONS'
    | 'INVALID_PLAN'
    | 'INVALID_LOG'
    | 'DONE_WITH_UNCHECKED_TASKS'
    | 'INVALID_EPIC'
    | 'EPIC_FILENAME_MISMATCH'
    | 'DUPLICATE_EPIC_ID'
    | 'INVALID_EPIC_HISTORY'
    | 'MISSING_EPIC'
    | 'EPIC_READY_TO_CLOSE'
    | 'DOR_NOT_MET'
    | 'WIP_OVER_LIMIT'
    | 'INVALID_TDD'
    | 'TDD_MISSING_RED'
    | 'UNKNOWN_HISTORY_ACTION';
  message: string;
}

export interface CheckResult {
  ok: boolean;
  ticketCount: number;
  epicCount: number;
  issues: CheckIssue[];
  warnings: CheckIssue[];
}

function detectDependencyCycles(ticketsById: ReadonlyMap<TicketId, Ticket>): CheckIssue[] {
  const issues: CheckIssue[] = [];
  const state = new Map<TicketId, 'visiting' | 'visited'>();
  const stack: TicketId[] = [];
  const reportedCycles = new Set<string>();

  function dfs(id: TicketId): void {
    state.set(id, 'visiting');
    stack.push(id);
    const ticket = ticketsById.get(id);
    if (ticket) {
      for (const depId of ticket.frontmatter.deps) {
        if (depId === id) {
          continue;
        }
        const depState = state.get(depId);
        if (depState === 'visiting') {
          const cycleStart = stack.indexOf(depId);
          const cycle = [...stack.slice(cycleStart), depId];
          const key = [...cycle].sort().join('->');
          if (!reportedCycles.has(key)) {
            reportedCycles.add(key);
            issues.push({
              ticketId: id,
              code: 'DEPENDENCY_CYCLE',
              message: `Ciclo de dependencias detectado: ${cycle.join(' → ')}.`,
            });
          }
        } else if (!depState && ticketsById.has(depId)) {
          dfs(depId);
        }
      }
    }
    stack.pop();
    state.set(id, 'visited');
  }

  for (const id of ticketsById.keys()) {
    if (!state.has(id)) {
      dfs(id);
    }
  }

  return issues;
}

/**
 * Ejecuta todas las comprobaciones de integridad sobre `.backlog/`:
 * configuración, `next-id`, esquema de cada ticket, dependencias, ciclos,
 * regla `listo` y coherencia completa del historial.
 */
export async function runBacklogCheck(backlogDir: string): Promise<CheckResult> {
  const issues: CheckIssue[] = [];
  const warnings: CheckIssue[] = [];

  let config: BacklogConfig | null = null;
  try {
    config = await readBacklogConfig(backlogDir);
  } catch (error) {
    issues.push({
      ticketId: null,
      code: 'INVALID_CONFIG',
      message: error instanceof Error ? error.message : String(error),
    });
  }

  let nextIdNum: number | null = null;
  try {
    nextIdNum = await readNextIdNumber(backlogDir);
  } catch (error) {
    issues.push({
      ticketId: null,
      code: 'INVALID_NEXT_ID',
      message: error instanceof Error ? error.message : String(error),
    });
  }

  const rawFiles = await listTicketFiles(backlogDir);
  const ticketsById = new Map<TicketId, Ticket>();
  let maxNumericId = 0;

  for (const file of rawFiles) {
    let parsed: Ticket;
    try {
      parsed = parseTicket(file.rawContent, file.relativePath);
    } catch (error) {
      const msg =
        error instanceof BacklogError
          ? error.message
          : `Error leyendo ${file.relativePath}: ${String(error)}`;
      issues.push({
        ticketId: file.fileName.replace(/\.md$/, ''),
        code: 'INVALID_TICKET',
        message: msg,
      });
      continue;
    }

    const expectedName = `${parsed.frontmatter.id}.md`;
    if (file.fileName !== expectedName) {
      issues.push({
        ticketId: parsed.frontmatter.id,
        code: 'FILENAME_MISMATCH',
        message: `File "${file.relativePath}" contains the id "${parsed.frontmatter.id}", but it should be named "${expectedName}".`,
      });
    }

    if (ticketsById.has(parsed.frontmatter.id)) {
      issues.push({
        ticketId: parsed.frontmatter.id,
        code: 'DUPLICATE_ID',
        message: `Identificador duplicado: ${parsed.frontmatter.id}.`,
      });
      continue;
    }

    const numericPart = Number.parseInt(
      parsed.frontmatter.id.slice(parsed.frontmatter.id.lastIndexOf('-') + 1),
      10,
    );
    if (!Number.isNaN(numericPart) && numericPart > maxNumericId) {
      maxNumericId = numericPart;
    }

    ticketsById.set(parsed.frontmatter.id, parsed);

    const sectionValidation = validateTicketSectionsAndContent(parsed, file.rawContent);
    issues.push(...sectionValidation.issues);
    warnings.push(...sectionValidation.warnings);
  }

  if (nextIdNum !== null && nextIdNum <= maxNumericId) {
    issues.push({
      ticketId: null,
      code: 'INVALID_NEXT_ID',
      message: `The next-id counter (${nextIdNum}) is less than or equal to the highest existing id (${maxNumericId}).`,
    });
  }

  for (const ticket of ticketsById.values()) {
    const fm = ticket.frontmatter;

    if (fm.parent !== null) {
      if (fm.parent === fm.id) {
        issues.push({
          ticketId: fm.id,
          code: 'SELF_DEPENDENCY',
          message: `${fm.id}: cannot be its own parent.`,
        });
      } else if (!ticketsById.has(fm.parent)) {
        issues.push({
          ticketId: fm.id,
          code: 'MISSING_PARENT',
          message: `${fm.id}: parent ticket "${fm.parent}" does not exist.`,
        });
      }
    }

    for (const depId of fm.deps) {
      if (depId === fm.id) {
        issues.push({
          ticketId: fm.id,
          code: 'SELF_DEPENDENCY',
          message: `${fm.id}: cannot depend on itself.`,
        });
      } else if (!ticketsById.has(depId)) {
        issues.push({
          ticketId: fm.id,
          code: 'MISSING_DEPENDENCY',
          message: `${fm.id}: dependency "${depId}" does not exist.`,
        });
      } else if (fm.status === 'ready') {
        const dep = ticketsById.get(depId);
        if (dep && dep.frontmatter.status !== 'done') {
          issues.push({
            ticketId: fm.id,
            code: 'UNMET_READY_DEPENDENCY',
            message: `${fm.id}: is in "ready" but its dependency ${depId} is in "${dep.frontmatter.status}" (it must be in "done").`,
          });
        }
      }
    }

    if (config) {
      for (const message of validateTicketAgainstConfig(fm, config)) {
        issues.push({ ticketId: fm.id, code: 'INVALID_TICKET', message: `${fm.id}: ${message}` });
      }
    }

    const tddValidation = validateTicketTdd(fm, config);
    issues.push(...tddValidation.issues);
    warnings.push(...tddValidation.warnings);

    const historyValidation = validateHistory(fm);
    issues.push(...historyValidation.issues);
    warnings.push(...historyValidation.warnings);
  }

  issues.push(...detectDependencyCycles(ticketsById));

  if (config) {
    warnings.push(...readinessWarnings(ticketsById, config));
  }

  const epicCheck = await validateEpicsInCheck(backlogDir, config, ticketsById);
  issues.push(...epicCheck.issues);
  warnings.push(...epicCheck.warnings);

  return {
    ok: issues.length === 0,
    ticketCount: rawFiles.length,
    epicCount: epicCheck.epicCount,
    issues,
    warnings,
  };
}
