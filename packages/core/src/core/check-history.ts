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
      message: `${fm.id}: the history is empty.`,
    });
    return { issues, warnings };
  }

  if (isForeignHistoryEntry(first) || (first.action !== 'create' && first.action !== 'propose')) {
    issues.push({
      ticketId: fm.id,
      code: 'INVALID_HISTORY',
      message: `${fm.id}: the first history entry must be "create" or "propose" (found "${first.action}").`,
    });
    return { issues, warnings };
  }

  const expectedInitialStatus = first.action === 'create' ? 'backlog' : 'proposed';
  if (first.to !== expectedInitialStatus) {
    issues.push({
      ticketId: fm.id,
      code: 'INVALID_HISTORY',
      message: `${fm.id}: the initial "${first.action}" entry must go to "${expectedInitialStatus}" (found "${first.to ?? 'empty'}").`,
    });
  }

  const firstRole = actorNameToRole(first.by);
  const initialPerm = ACTION_PERMISSIONS[first.action];
  if (!initialPerm.allowedRoles.includes(firstRole)) {
    issues.push({
      ticketId: fm.id,
      code: 'INVALID_HISTORY',
      message: `${fm.id}: actor "${first.by}" (role "${firstRole}") is not allowed to "${first.action}" in the initial history entry.`,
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
        message: `${fm.id}: history entry #${pos} is dated before the previous entry (${entry.at}).`,
      });
    }
    prevTimestamp = ts;

    if (isForeignHistoryEntry(entry)) {
      // Escrita por un Loomwork más nuevo (LW-0030): se avisa y no se valida.
      // Si declara un estado destino válido, el estado simulado lo sigue.
      warnings.push({
        ticketId: fm.id,
        code: 'UNKNOWN_HISTORY_ACTION',
        message: `${fm.id}: entry #${pos} uses the unknown action "${entry.action}" (written by a newer Loomwork); it is kept unvalidated.`,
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
        message: `${fm.id}: the action "${entry.action}" in entry #${pos} can only appear at the start of the history.`,
      });
      continue;
    }

    if (isNonTransitionHistoryAction(entry.action)) {
      const perm = ACTION_PERMISSIONS[entry.action];
      if (!perm.allowedRoles.includes(role)) {
        issues.push({
          ticketId: fm.id,
          code: 'INVALID_HISTORY',
          message: `${fm.id}: actor "${entry.by}" (role "${role}") could not run "${entry.action}" in entry #${pos}.`,
        });
      }
      continue;
    }

    if (!entry.from || !entry.to) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id}: entry #${pos} ("${entry.action}") must set "from" and "to".`,
      });
      continue;
    }

    if (entry.action === 'approve' && (entry.from !== 'proposed' || entry.to !== 'backlog')) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id}: "approve" in entry #${pos} can only go from "proposed" to "backlog".`,
      });
    }

    if (entry.action === 'reject' && (entry.from !== 'proposed' || entry.to !== 'discarded')) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id}: "reject" in entry #${pos} can only go from "proposed" to "discarded".`,
      });
    }

    if (entry.from !== simulatedStatus) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id}: discontinuity at entry #${pos}: the ticket was in "${simulatedStatus}" but the transition starts from "${entry.from}".`,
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
        message: `${fm.id}: invalid transition "${entry.from}" → "${entry.to}" in entry #${pos}.`,
      });
      simulatedStatus = entry.to;
      continue;
    }

    if (!spec.allowedRoles.includes(role)) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id} (entry #${pos} by "${entry.by}"): role "${role}" cannot perform the transition "${entry.from}" → "${entry.to}".`,
      });
    }

    if (spec.requiresReason && (!entry.reason || entry.reason.trim().length === 0)) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id} (entry #${pos}): the transition "${entry.from}" → "${entry.to}" requires a reason.`,
      });
    }

    const effectivePr = entry.pr ?? fm.pr;
    if (spec.requiresPr && (!effectivePr || effectivePr <= 0)) {
      issues.push({
        ticketId: fm.id,
        code: 'INVALID_HISTORY',
        message: `${fm.id} (entry #${pos}): the transition "${entry.from}" → "${entry.to}" requires a PR.`,
      });
    }

    simulatedStatus = entry.to;
  }

  if (simulatedStatus !== fm.status) {
    issues.push({
      ticketId: fm.id,
      code: 'INVALID_HISTORY',
      message: `${fm.id}: the final ticket status ("${fm.status}") does not match the last status in the history ("${simulatedStatus}").`,
    });
  }

  return { issues, warnings };
}
