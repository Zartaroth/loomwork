import { isNonTransitionHistoryAction } from '../domain/action-permissions.ts';
import { ACTION_PERMISSIONS, actorNameToRole } from '../domain/permissions.ts';
import { findTransitionSpec } from '../domain/state-machine.ts';
import { findV1TransitionSpec } from '../domain/v1-state-machine.ts';
import { parseTicket } from '../domain/codec.ts';
import { BacklogError } from '../domain/errors.ts';
import { validateTicketAgainstConfig } from '../domain/config-rules.ts';
import { validateTicketTdd } from './check-tdd.ts';
import { readinessWarnings } from './check-readiness.ts';
import type { BacklogConfig, Ticket, TicketFrontmatter, TicketId } from '../domain/types.ts';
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
    | 'TDD_MISSING_RED';
  message: string;
}

export interface CheckResult {
  ok: boolean;
  ticketCount: number;
  epicCount: number;
  issues: CheckIssue[];
  warnings: CheckIssue[];
}

function validateHistory(fm: TicketFrontmatter): CheckIssue[] {
  const issues: CheckIssue[] = [];
  const [first, ...rest] = fm.history;
  if (!first) {
    issues.push({
      ticketId: fm.id,
      code: 'INVALID_HISTORY',
      message: `${fm.id}: el historial está vacío.`,
    });
    return issues;
  }

  if (first.action !== 'create' && first.action !== 'propose') {
    issues.push({
      ticketId: fm.id,
      code: 'INVALID_HISTORY',
      message: `${fm.id}: la primera entrada del historial debe ser "create" o "propose" (encontrado "${first.action}").`,
    });
    return issues;
  }

  const expectedInitialStatus = first.action === 'create' ? 'backlog' : 'proposed';
  if (first.to !== expectedInitialStatus) {
    issues.push({
      ticketId: fm.id,
      code: 'INVALID_HISTORY',
      message: `${fm.id}: la entrada inicial "${first.action}" debe ir a "${expectedInitialStatus}" (encontrado "${first.to ?? 'vacío'}").`,
    });
  }

  const firstRole = actorNameToRole(first.by);
  const initialPerm = ACTION_PERMISSIONS[first.action];
  if (!initialPerm.allowedRoles.includes(firstRole)) {
    issues.push({
      ticketId: fm.id,
      code: 'INVALID_HISTORY',
      message: `${fm.id}: el actor "${first.by}" (rol "${firstRole}") no tiene permiso para "${first.action}" en la entrada inicial del historial.`,
    });
  }

  if (first.by !== fm.created.by || first.at !== fm.created.at) {
    issues.push({
      ticketId: fm.id,
      code: 'INVALID_HISTORY',
      message: `${fm.id}: la entrada inicial del historial (${first.by} @ ${first.at}) no coincide con created (${fm.created.by} @ ${fm.created.at}).`,
    });
  }

  let simulatedStatus = first.to ?? expectedInitialStatus;
  let prevTimestamp = Date.parse(first.at);

  for (let idx = 0; idx < rest.length; idx += 1) {
    const entry = rest[idx];
    if (!entry) {
      continue;
    }
    const pos = idx + 2;
    const ts = Date.parse(entry.at);
    if (ts < prevTimestamp) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id}: la entrada #${pos} del historial tiene fecha anterior a la entrada previa (${entry.at}).`,
      });
    }
    prevTimestamp = ts;

    const role = actorNameToRole(entry.by);

    if (entry.action === 'create' || entry.action === 'propose') {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id}: la acción "${entry.action}" en la entrada #${pos} solo puede aparecer al inicio del historial.`,
      });
      continue;
    }

    if (isNonTransitionHistoryAction(entry.action)) {
      const perm = ACTION_PERMISSIONS[entry.action];
      if (!perm.allowedRoles.includes(role)) {
        issues.push({
          ticketId: fm.id,
          code: 'INVALID_HISTORY',
          message: `${fm.id}: el actor "${entry.by}" (rol "${role}") no podía ejecutar "${entry.action}" en la entrada #${pos}.`,
        });
      }
      continue;
    }

    if (!entry.from || !entry.to) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id}: la entrada #${pos} ("${entry.action}") debe indicar "from" y "to".`,
      });
      continue;
    }

    if (entry.action === 'approve' && (entry.from !== 'proposed' || entry.to !== 'backlog')) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id}: "approve" en la entrada #${pos} solo puede ir de "proposed" a "backlog".`,
      });
    }

    if (entry.action === 'reject' && (entry.from !== 'proposed' || entry.to !== 'discarded')) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id}: "reject" en la entrada #${pos} solo puede ir de "proposed" a "discarded".`,
      });
    }

    if (entry.from !== simulatedStatus) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id}: discontinuidad en la entrada #${pos}: el ticket estaba en "${simulatedStatus}" pero la transición parte de "${entry.from}".`,
      });
    }

    const spec =
      entry.rules === 'v1'
        ? findV1TransitionSpec(entry.from, entry.to)
        : findTransitionSpec(entry.from, entry.to);
    if (!spec) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id}: transición inválida "${entry.from}" → "${entry.to}" en la entrada #${pos}.`,
      });
      simulatedStatus = entry.to;
      continue;
    }

    if (!spec.allowedRoles.includes(role)) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id} (entrada #${pos} por "${entry.by}"): el rol "${role}" no puede realizar la transición "${entry.from}" → "${entry.to}".`,
      });
    }

    if (spec.requiresReason && (!entry.reason || entry.reason.trim().length === 0)) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id} (entrada #${pos}): la transición "${entry.from}" → "${entry.to}" exige motivo.`,
      });
    }

    const effectivePr = entry.pr ?? fm.pr;
    if (spec.requiresPr && (!effectivePr || effectivePr <= 0)) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id} (entrada #${pos}): la transición "${entry.from}" → "${entry.to}" exige PR.`,
      });
    }

    simulatedStatus = entry.to;
  }

  if (simulatedStatus !== fm.status) {
    issues.push({
      ticketId: fm.id,
      code: 'INVALID_HISTORY',
      message: `${fm.id}: el estado final del ticket ("${fm.status}") no coincide con el último estado del historial ("${simulatedStatus}").`,
    });
  }

  return issues;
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
        message: `El fichero "${file.relativePath}" contiene el id "${parsed.frontmatter.id}", debería llamarse "${expectedName}".`,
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
      message: `El contador next-id (${nextIdNum}) es menor o igual que el mayor id existente (${maxNumericId}).`,
    });
  }

  for (const ticket of ticketsById.values()) {
    const fm = ticket.frontmatter;

    if (fm.parent !== null) {
      if (fm.parent === fm.id) {
        issues.push({
          ticketId: fm.id,
          code: 'SELF_DEPENDENCY',
          message: `${fm.id}: no puede ser parent de sí mismo.`,
        });
      } else if (!ticketsById.has(fm.parent)) {
        issues.push({
          ticketId: fm.id,
          code: 'MISSING_PARENT',
          message: `${fm.id}: el ticket parent "${fm.parent}" no existe.`,
        });
      }
    }

    for (const depId of fm.deps) {
      if (depId === fm.id) {
        issues.push({
          ticketId: fm.id,
          code: 'SELF_DEPENDENCY',
          message: `${fm.id}: no puede depender de sí mismo.`,
        });
      } else if (!ticketsById.has(depId)) {
        issues.push({
          ticketId: fm.id,
          code: 'MISSING_DEPENDENCY',
          message: `${fm.id}: la dependencia "${depId}" no existe.`,
        });
      } else if (fm.status === 'ready') {
        const dep = ticketsById.get(depId);
        if (dep && dep.frontmatter.status !== 'done') {
          issues.push({
            ticketId: fm.id,
            code: 'UNMET_READY_DEPENDENCY',
            message: `${fm.id}: está en "ready" pero su dependencia ${depId} está en "${dep.frontmatter.status}" (debe estar en "done").`,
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

    issues.push(...validateHistory(fm));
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
