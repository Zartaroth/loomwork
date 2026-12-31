import type { BacklogConfig, SupportedStatusLanguage, TicketStatus } from '@loomwork/core';
import { en, es, getPanelStrings, type PanelStrings } from '../i18n/index.ts';

export const STATUS_META: Record<TicketStatus, { tone: string }> = {
  proposed: { tone: 'violet' },
  backlog: { tone: 'neutral' },
  ready: { tone: 'blue' },
  planning: { tone: 'blue' },
  'plan-review': { tone: 'amber' },
  'in-progress': { tone: 'accent' },
  blocked: { tone: 'danger' },
  'in-review': { tone: 'amber' },
  done: { tone: 'success' },
  discarded: { tone: 'muted' },
};

export function getColumnLabel(
  status: TicketStatus,
  config: BacklogConfig | null | undefined,
  language?: SupportedStatusLanguage | null,
): string {
  const configured = config?.statuses?.find((item) => item.id === status)?.column?.trim();
  if (configured && configured !== en.statuses[status] && configured !== es.statuses[status]) {
    return configured;
  }
  return getPanelStrings(language).statuses[status];
}

const TRANSITION_KEY_BY_EDGE: Record<string, keyof PanelStrings['transitions']> = {
  'proposed->backlog': 'proposedToBacklog',
  'proposed->discarded': 'proposedToDiscarded',
  'backlog->ready': 'backlogToReady',
  'ready->backlog': 'readyToBacklog',
  'ready->planning': 'readyToPlanning',
  'planning->plan-review': 'planningToPlanReview',
  'planning->in-progress': 'planningToInProgress',
  'plan-review->in-progress': 'planReviewToInProgress',
  'plan-review->planning': 'planReviewToPlanning',
  'planning->ready': 'unassign',
  'plan-review->ready': 'unassign',
  'in-progress->ready': 'unassign',
  'blocked->ready': 'unassign',
  'in-progress->blocked': 'inProgressToBlocked',
  'blocked->in-progress': 'blockedToInProgress',
  'in-progress->in-review': 'inProgressToInReview',
  'in-review->in-progress': 'inReviewToInProgress',
  'in-review->done': 'markDone',
  'in-progress->done': 'markDone',
  'discarded->backlog': 'discardedToBacklog',
};

export function transitionButtonLabel(
  from: TicketStatus,
  to: TicketStatus,
  config?: BacklogConfig | null,
  language?: SupportedStatusLanguage | null,
): string {
  const t = getPanelStrings(language);
  if (to === 'discarded' && from !== 'proposed') {
    return t.transitions.discard;
  }
  const key = TRANSITION_KEY_BY_EDGE[`${from}->${to}`];
  if (key) {
    return t.transitions[key];
  }
  return `${t.common.moveToPrefix} ${getColumnLabel(to, config, language)}`;
}

export function formatRoleLabel(role: string, language?: SupportedStatusLanguage | null): string {
  if (!role) return getPanelStrings(language).common.role;
  return role
    .split('-')
    .map((part) => (part.length > 0 ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(' ');
}

export function formatRoleTooltip(
  role: string,
  config: BacklogConfig | null | undefined,
  language?: SupportedStatusLanguage | null,
): string {
  const t = getPanelStrings(language);
  if (role === 'owner') {
    return `${t.common.rolePrefix} ${t.common.ownerHuman}`;
  }
  const entry = config?.roster?.[role];
  if (!entry) {
    return `${t.common.rolePrefix} ${role}`;
  }
  const details = [
    entry.tool,
    entry.model,
    entry.effort ? `${t.common.effort}: ${entry.effort}` : null,
  ].filter(Boolean);
  return details.length > 0
    ? `${t.common.rolePrefix} ${role} (${details.join(' · ')})`
    : `${t.common.rolePrefix} ${role}`;
}

export function renderRoleIconSvg(role: string): string {
  switch (role) {
    case 'builder':
      return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><path d="M8 1.5l1.8 4.7L14.5 8l-4.7 1.8L8 14.5l-1.8-4.7L1.5 8l4.7-1.8z" fill="currentColor"/></svg>';
    case 'orchestrator':
      return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>';
    case 'solver':
      return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><path d="M3 4.5h10M3 8h7M3 11.5h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    case 'runner':
      return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><path d="M9.5 1.5L4 9h4l-1.5 5.5L12 7H8z" fill="currentColor"/></svg>';
    case 'owner':
      return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><circle cx="8" cy="5.2" r="2.7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3 13.5c.8-2.4 2.7-3.5 5-3.5s4.2 1.1 5 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
    default:
      return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="8" cy="8" r="1.8" fill="currentColor"/></svg>';
  }
}

export function renderExpandIconSvg(): string {
  return '<svg viewBox="0 0 16 16" class="ui-svg" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

export function renderFilterIconSvg(): string {
  return '<svg viewBox="0 0 16 16" class="ui-svg" aria-hidden="true"><path d="M2.5 3.5h11l-4.2 5v4l-2.6-1.3V8.5l-4.2-5z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
}

export function renderChevronIconSvg(): string {
  return '<svg viewBox="0 0 16 16" class="chevron-svg" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

export function escapeHtmlText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatShortDate(iso: string, language?: SupportedStatusLanguage | null): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(language === 'es' ? 'es-ES' : 'en-US', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
