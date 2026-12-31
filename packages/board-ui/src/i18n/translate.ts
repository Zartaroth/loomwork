import type {
  BacklogConfig,
  DorRuleResult,
  SupportedStatusLanguage,
  TicketStatus,
} from '@loomwork/core';
import { en } from './en.ts';
import { es } from './es.ts';
import type { KnownBackendErrorCode, PanelStrings } from './types.ts';

const STATUS_SET = new Set<string>(Object.keys(en.statuses));

function getStrings(language?: SupportedStatusLanguage | null): PanelStrings {
  return language === 'es' ? es : en;
}

function formatStatusId(
  rawStatus: string,
  config: BacklogConfig | null | undefined,
  language?: SupportedStatusLanguage | null,
): string {
  if (!STATUS_SET.has(rawStatus)) {
    return rawStatus;
  }
  const status = rawStatus as TicketStatus;
  const configured = config?.statuses?.find((item) => item.id === status)?.column?.trim();
  if (configured && configured !== en.statuses[status] && configured !== es.statuses[status]) {
    return configured;
  }
  return getStrings(language).statuses[status];
}

/**
 * Returns the localized description tooltip for a transition `(from, to)`.
 */
export function translateTransitionDescription(
  from: TicketStatus,
  to: TicketStatus,
  fallback: string,
  language?: SupportedStatusLanguage | null,
): string {
  const t = getStrings(language);
  return t.transitionDescriptions[`${from}->${to}`] ?? fallback;
}

/**
 * Translates a Definition of Ready rule failure message into the active UI language.
 */
export function translateDorRuleMessage(
  rule: Pick<DorRuleResult, 'id' | 'message'>,
  language?: SupportedStatusLanguage | null,
): string {
  if (language !== 'es') {
    return rule.message;
  }
  const d = es.dor;
  const msg = rule.message;

  const secMatch = /^Missing or empty Spec sections \(### headings\):\s*(.+?)\.?$/i.exec(msg);
  if (rule.id === 'sections' && secMatch?.[1]) {
    return `${d.sectionsMissingPrefix} ${secMatch[1]}.`;
  }
  if (rule.id === 'done-when') {
    return d.doneWhenMissing;
  }
  const dupMatch = /^"Done when" repeats acceptance ids:\s*(.+?)\.?$/i.exec(msg);
  if (rule.id === 'acceptance-ids') {
    return dupMatch?.[1]
      ? `${d.acceptanceIdsDuplicatePrefix} ${dupMatch[1]}.`
      : d.acceptanceIdsMissing;
  }
  const sizeMatch = /^Size\s+(\S+)\s+is too big/i.exec(msg);
  if (rule.id === 'size' && sizeMatch?.[1]) {
    return `${d.sizeTooBigPrefix} ${sizeMatch[1]} ${d.sizeTooBigSuffix}`;
  }
  const depsMatch = /^Dependencies not done:\s*(.+?)\.?$/i.exec(msg);
  if (rule.id === 'deps' && depsMatch?.[1]) {
    const localizedList = depsMatch[1].replaceAll('(missing)', `(${d.missingSuffix})`);
    return `${d.depsPendingPrefix} ${localizedList}.`;
  }
  const roleMatch = /^Role\s+"([^"]+)"\s+is not in the roster\s*(\([^)]+\))?\.?$/i.exec(msg);
  if (rule.id === 'role' && roleMatch?.[1]) {
    return `${d.roleInvalidPrefix} "${roleMatch[1]}" ${d.roleInvalidSuffix}${roleMatch[2] ? ` ${roleMatch[2]}` : ''}.`;
  }
  if (rule.id === 'bug-regression-test') {
    return d.bugRegressionMissing;
  }
  return msg;
}

/**
 * Translates a core transition rejection reason into the active UI language when possible.
 */
export function translateTransitionReason(
  reason: string,
  config: BacklogConfig | null | undefined,
  language?: SupportedStatusLanguage | null,
): string {
  if (language !== 'es') {
    return reason;
  }
  const tr = es.transitionReasons;

  if (reason.startsWith('Definition of Ready:')) {
    const body = reason.slice('Definition of Ready:'.length).trim();
    const translatedBody = body
      .replace(/\bmissing\b/gi, es.dor.missingSuffix)
      .replace(/Missing or empty Spec sections \(### headings\):/gi, es.dor.sectionsMissingPrefix)
      .replace(
        /"Done when" needs at least one checkbox \(- \[ \] AC1 …\)\./gi,
        es.dor.doneWhenMissing,
      )
      .replace(
        /"Done when" needs at least one acceptance criterion with an id \(- \[ \] AC1 …\)\./gi,
        es.dor.acceptanceIdsMissing,
      )
      .replace(/Dependencies not done:/gi, es.dor.depsPendingPrefix)
      .replace(
        /A bug must name its regression test in "Done when"\./gi,
        es.dor.bugRegressionMissing,
      );
    return `${tr.definitionOfReadyPrefix} ${translatedBody}`;
  }

  const alreadyMatch = /^Ticket\s+(\S+)\s+is already in status\s+"([^"]+)"\.?$/i.exec(reason);
  if (alreadyMatch?.[1] && alreadyMatch[2]) {
    return `${alreadyMatch[1]}: ${tr.alreadyInStatusPrefix} "${formatStatusId(alreadyMatch[2], config, language)}".`;
  }

  const machineMatch =
    /^Transition not allowed by the state machine:\s*"([^"]+)"\s*→\s*"([^"]+)"\.?$/i.exec(reason);
  if (machineMatch?.[1] && machineMatch[2]) {
    return `${es.drag.transitionNotAllowedPrefix} "${formatStatusId(machineMatch[1], config, language)}" → "${formatStatusId(machineMatch[2], config, language)}".`;
  }

  const roleMatch =
    /^Role\s+"([^"]+)"\s+\(([^)]+)\)\s+cannot move a ticket from\s+"([^"]+)"\s+to\s+"([^"]+)"\.\s+Allowed roles:\s*(.+?)\.?$/i.exec(
      reason,
    );
  if (roleMatch?.[1] && roleMatch[3] && roleMatch[4] && roleMatch[5]) {
    return `${tr.notAllowedByRolePrefix} ${roleMatch[1]} (${formatStatusId(roleMatch[3], config, language)} → ${formatStatusId(roleMatch[4], config, language)}). ${tr.allowedRolesPrefix} ${roleMatch[5]}.`;
  }

  const workerMatch =
    /^Worker\s+"([^"]+)"\s+can only move its own assigned ticket\s+\(([^)]+)\s+is not assigned to its session or dispatch\)\.?$/i.exec(
      reason,
    );
  if (workerMatch?.[1] && workerMatch[2]) {
    return `${tr.workerOwnTicketPrefix} ${workerMatch[1]} (${workerMatch[2]} ${tr.workerNotAssignedSuffix})`;
  }

  const sizeMatch =
    /^Tickets of size\s+"([^"]+)"\s+cannot move from\s+"([^"]+)"\s+to\s+"([^"]+)"\s+\(allowed sizes:\s*([^)]+)\)\.?$/i.exec(
      reason,
    );
  if (sizeMatch?.[1] && sizeMatch[2] && sizeMatch[3] && sizeMatch[4]) {
    return `${tr.sizeNotAllowedPrefix} ${sizeMatch[1]} (${formatStatusId(sizeMatch[2], config, language)} → ${formatStatusId(sizeMatch[3], config, language)}). ${tr.allowedSizesPrefix} ${sizeMatch[4]}.`;
  }

  const depsMatch =
    /^Cannot move\s+\S+\s+to\s+"([^"]+)"\s+because it has unfinished dependencies:\s*(.+?)\.?$/i.exec(
      reason,
    );
  if (depsMatch?.[1] && depsMatch[2]) {
    const localizedDeps = depsMatch[2].replaceAll('(does not exist)', `(${tr.missingDepSuffix})`);
    return `${tr.pendingDepsPrefix} ${localizedDeps} (→ ${formatStatusId(depsMatch[1], config, language)}).`;
  }

  return reason;
}

/**
 * Translates a backend/host error message using its `errorCode` and known message patterns.
 */
export function translateBackendError(
  errorCode: string | undefined,
  errorMessage: string | undefined,
  config: BacklogConfig | null | undefined,
  language?: SupportedStatusLanguage | null,
): string {
  const t = getStrings(language);
  const raw = errorMessage?.trim() ?? '';

  if (language === 'es') {
    if (errorCode === 'PROJECT_MISMATCH') {
      return t.errorCodes.PROJECT_MISMATCH;
    }
    if (raw) {
      const translatedReason = translateTransitionReason(raw, config, language);
      if (translatedReason !== raw) {
        return translatedReason;
      }
      if (raw === 'Could not open the backlog board.') {
        return t.errors.openBoardFailed;
      }
      if (raw === 'There is no initialized .loomwork/ directory to open the board.') {
        return t.board.notInitializedBody;
      }
    }
    if (errorCode && errorCode in t.errorCodes) {
      return raw || t.errorCodes[errorCode as KnownBackendErrorCode];
    }
  }

  if (raw) {
    return raw;
  }
  if (errorCode && errorCode in t.errorCodes) {
    return t.errorCodes[errorCode as KnownBackendErrorCode];
  }
  return t.errors.operationFailed;
}
