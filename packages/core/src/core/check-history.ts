import { isNonTransitionHistoryAction } from '../domain/action-permissions.ts';
import { isForeignHistoryEntry } from '../domain/history-entry.ts';
import { ACTION_PERMISSIONS, actorNameToRole } from '../domain/permissions.ts';
import { findTransitionSpec } from '../domain/state-machine.ts';
import { isTicketStatus, type TicketFrontmatter } from '../domain/types.ts';
import { findV1TransitionSpec } from '../domain/v1-state-machine.ts';
import type { CheckIssue } from './check.ts';

export interface HistoryValidation {
  issues: CheckIssue[];
  warnings: CheckIssue[];
}

export function validateHistory(fm: TicketFrontmatter): HistoryValidation {
  const issues: CheckIssue[] = [];
  const warnings: CheckIssue[] = [];
  const [first, ...rest] = fm.history;
  if (!first) {
    issues.push({
      ticketId: fm.id,
      code: 'INVALID_HISTORY',
      message: `${fm.id}: el historial está vacío.`,
    });
    return { issues, warnings };
  }

  if (isForeignHistoryEntry(first) || (first.action !== 'create' && first.action !== 'propose')) {
    issues.push({
      ticketId: fm.id,
      code: 'INVALID_HISTORY',
      message: `${fm.id}: la primera entrada del historial debe ser "create" o "propose" (encontrado "${first.action}").`,
    });
    return { issues, warnings };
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

    if (isForeignHistoryEntry(entry)) {
      // Escrita por un Loomwork más nuevo (LW-0030): se avisa y no se valida.
      // Si declara un estado destino válido, el estado simulado lo sigue.
      warnings.push({
        ticketId: fm.id,
        code: 'UNKNOWN_HISTORY_ACTION',
        message: `${fm.id}: la entrada #${pos} usa la acción desconocida "${entry.action}" (written by a newer Loomwork); se conserva sin validar.`,
      });
      if (isTicketStatus(entry.to)) {
        simulatedStatus = entry.to;
      }
      continue;
    }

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

  return { issues, warnings };
}
