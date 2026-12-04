import type { AgentName, TicketPriority, TicketStatus } from '../../vendor/backlog-core.d.mts';

export const STATUS_META: Record<
  TicketStatus,
  { label: string; shortLabel: string; tone: string }
> = {
  propuesta: { label: 'Propuestas', shortLabel: 'Prop.', tone: 'violet' },
  backlog: { label: 'Backlog', shortLabel: 'Backlog', tone: 'neutral' },
  listo: { label: 'Listo', shortLabel: 'Listo', tone: 'blue' },
  'en-curso': { label: 'En curso', shortLabel: 'En curso', tone: 'accent' },
  bloqueado: { label: 'Bloqueado', shortLabel: 'Bloq.', tone: 'danger' },
  'en-revision': { label: 'En revisión', shortLabel: 'Revisión', tone: 'amber' },
  hecho: { label: 'Hecho', shortLabel: 'Hecho', tone: 'success' },
  descartado: { label: 'Descartado', shortLabel: 'Desc.', tone: 'muted' },
};

export const TRANSITION_ACTION_LABELS: Record<string, string> = {
  'propuesta->backlog': 'Aprobar',
  'propuesta->descartado': 'Rechazar',
  'backlog->listo': 'Marcar listo',
  'listo->backlog': 'Devolver a backlog',
  'listo->en-curso': 'Iniciar',
  'en-curso->listo': 'Devolver a listo',
  'en-curso->bloqueado': 'Bloquear',
  'bloqueado->en-curso': 'Reanudar',
  'bloqueado->listo': 'Devolver a listo',
  'en-curso->en-revision': 'Enviar a revisión',
  'en-revision->en-curso': 'Pedir cambios',
  'en-revision->hecho': 'Marcar hecho',
  'en-curso->hecho': 'Marcar hecho',
  'descartado->backlog': 'Reabrir',
};

export function transitionButtonLabel(from: TicketStatus, to: TicketStatus): string {
  if (to === 'descartado' && from !== 'propuesta') {
    return 'Descartar';
  }
  return TRANSITION_ACTION_LABELS[`${from}->${to}`] ?? `Mover a ${STATUS_META[to].label}`;
}

export const PRIORITY_LABELS: Record<TicketPriority, string> = {
  alta: 'Alta',
  media: 'Media',
  baja: 'Baja',
};

export const AGENT_LABELS: Record<AgentName, string> = {
  agy: 'Agy',
  sonnet: 'Sonnet',
  haiku: 'Haiku',
  opus: 'Opus',
  titular: 'Titular',
};

export function renderAgentIconSvg(agent: AgentName): string {
  switch (agent) {
    case 'agy':
      return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><path d="M8 1.5l1.8 4.7L14.5 8l-4.7 1.8L8 14.5l-1.8-4.7L1.5 8l4.7-1.8z" fill="currentColor"/></svg>';
    case 'opus':
      return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>';
    case 'sonnet':
      return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><path d="M3 4.5h10M3 8h7M3 11.5h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    case 'haiku':
      return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><path d="M9.5 1.5L4 9h4l-1.5 5.5L12 7H8z" fill="currentColor"/></svg>';
    case 'titular':
      return '<svg viewBox="0 0 16 16" class="agent-svg" aria-hidden="true"><circle cx="8" cy="5.2" r="2.7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3 13.5c.8-2.4 2.7-3.5 5-3.5s4.2 1.1 5 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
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
