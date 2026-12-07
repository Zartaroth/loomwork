import type { BacklogConfig, TicketPriority, TicketStatus } from '../../vendor/backlog-core.d.mts';

export const STATUS_META: Record<
  TicketStatus,
  { label: string; shortLabel: string; tone: string }
> = {
  proposed: { label: 'Proposals', shortLabel: 'Prop.', tone: 'violet' },
  backlog: { label: 'Backlog', shortLabel: 'Backlog', tone: 'neutral' },
  ready: { label: 'Ready', shortLabel: 'Ready', tone: 'blue' },
  planning: { label: 'Planning', shortLabel: 'Plan.', tone: 'blue' },
  'plan-review': { label: 'Plan review', shortLabel: 'P.Rev.', tone: 'amber' },
  'in-progress': { label: 'In progress', shortLabel: 'Prog.', tone: 'accent' },
  blocked: { label: 'Blocked', shortLabel: 'Block.', tone: 'danger' },
  'in-review': { label: 'In review', shortLabel: 'Review', tone: 'amber' },
  done: { label: 'Done', shortLabel: 'Done', tone: 'success' },
  discarded: { label: 'Discarded', shortLabel: 'Disc.', tone: 'muted' },
};

export function getColumnLabel(
  status: TicketStatus,
  config: BacklogConfig | null | undefined,
): string {
  const configured = config?.statuses?.find((item) => item.id === status)?.column?.trim();
  if (configured) {
    return configured;
  }
  return STATUS_META[status].label;
}

export const TRANSITION_ACTION_LABELS: Record<string, string> = {
  'proposed->backlog': 'Aprobar',
  'proposed->discarded': 'Rechazar',
  'backlog->ready': 'Marcar listo',
  'ready->backlog': 'Devolver a backlog',
  'ready->planning': 'Iniciar',
  'planning->plan-review': 'Enviar plan a revisión',
  'planning->in-progress': 'Iniciar ejecución',
  'plan-review->in-progress': 'Aprobar plan',
  'plan-review->planning': 'Rechazar plan',
  'planning->ready': 'Desasignar',
  'plan-review->ready': 'Desasignar',
  'in-progress->ready': 'Desasignar',
  'blocked->ready': 'Desasignar',
  'in-progress->blocked': 'Bloquear',
  'blocked->in-progress': 'Reanudar',
  'in-progress->in-review': 'Enviar a revisión',
  'in-review->in-progress': 'Pedir cambios',
  'in-review->done': 'Marcar hecho',
  'in-progress->done': 'Marcar hecho',
  'discarded->backlog': 'Reabrir',
};

export function transitionButtonLabel(
  from: TicketStatus,
  to: TicketStatus,
  config?: BacklogConfig | null,
): string {
  if (to === 'discarded' && from !== 'proposed') {
    return 'Descartar';
  }
  return TRANSITION_ACTION_LABELS[`${from}->${to}`] ?? `Mover a ${getColumnLabel(to, config)}`;
}

export const PRIORITY_LABELS: Record<TicketPriority, string> = {
  alta: 'Alta',
  media: 'Media',
  baja: 'Baja',
};

export function formatRoleLabel(role: string): string {
  if (!role) return 'Role';
  return role
    .split('-')
    .map((part) => (part.length > 0 ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(' ');
}

export function formatRoleTooltip(role: string, config: BacklogConfig | null | undefined): string {
  if (role === 'owner') {
    return 'Rol: owner (humano)';
  }
  const entry = config?.roster?.[role];
  if (!entry) {
    return `Rol: ${role}`;
  }
  const details = [entry.tool, entry.model, entry.effort ? `effort: ${entry.effort}` : null].filter(
    Boolean,
  );
  return details.length > 0 ? `Rol: ${role} (${details.join(' · ')})` : `Rol: ${role}`;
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

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
