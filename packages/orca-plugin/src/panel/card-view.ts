import type {
  AllowedTransitionOption,
  BacklogConfig,
  TicketStatus,
} from '../../vendor/backlog-core.d.mts';
import type { TicketCardDto } from '../protocol.ts';
import {
  escapeHtmlText,
  formatRoleLabel,
  formatRoleTooltip,
  PRIORITY_LABELS,
  renderRoleIconSvg,
} from './icons.ts';
import type { PanelAppState } from './state.ts';

export function getColumnDropEvaluation(
  draggedCard: TicketCardDto,
  targetStatus: TicketStatus,
): { allowed: boolean; reason: string; spec?: AllowedTransitionOption['spec'] } {
  const fromStatus = draggedCard.frontmatter.status;
  if (fromStatus === targetStatus) {
    return { allowed: false, reason: 'El ticket ya está en esta columna.' };
  }
  const match = draggedCard.allowedTransitions.find((item) => item.to === targetStatus);
  if (!match) {
    return {
      allowed: false,
      reason: `Transición no permitida por la máquina de estados: "${fromStatus}" → "${targetStatus}".`,
    };
  }
  if (!match.allowed) {
    return {
      allowed: false,
      reason: match.reason ?? 'Transición no permitida por el núcleo.',
      spec: match.spec,
    };
  }
  return {
    allowed: true,
    reason: match.spec.description,
    spec: match.spec,
  };
}

function buildTicketBadges(
  card: TicketCardDto,
  state: PanelAppState,
): {
  liveDot: string;
  criticalBadge: string;
  epicBadge: string;
  prBadge: string;
  depsBadge: string;
  areasHtml: string;
  dorBadge: string;
} {
  const fm = card.frontmatter;
  const liveDot = card.liveAgent
    ? `<span class="live-agent-pill tone-${card.liveAgent.tone}" title="${escapeHtmlText(`${card.liveAgent.title ?? formatRoleLabel(fm.role)}: ${card.liveAgent.label}`)}"><span class="live-dot ${card.liveAgent.pulse ? 'is-pulsing' : ''}"></span><span>${escapeHtmlText(card.liveAgent.label)}</span></span>`
    : '';

  const criticalBadge = isCardCritical(card, state.snapshot?.config)
    ? `<span class="chip chip-critical" title="Ticket crítico: requiere tester separado (solver → red → builder)">Crítico</span>`
    : '';

  const epicSummary = fm.epic ? state.snapshot?.epics?.find((e) => e.id === fm.epic) : undefined;
  const epicBadge = fm.epic
    ? `<span class="chip chip-epic" title="${escapeHtmlText(epicSummary ? `${fm.epic}: ${epicSummary.title}` : fm.epic)}">${escapeHtmlText(fm.epic)}</span>`
    : '';

  const prBadge = fm.pr
    ? `<span class="chip chip-pr pr-${card.prStatus?.state ?? 'open'}" title="PR #${fm.pr}${card.prStatus ? ` (${card.prStatus.label})` : ''}">#${fm.pr}${card.prStatus ? ` · ${escapeHtmlText(card.prStatus.label)}` : ''}</span>`
    : '';

  const depsBadge =
    card.pendingDepsCount > 0
      ? `<span class="chip chip-deps-pending" title="Dependencias pendientes de finalizar">${card.pendingDepsCount} dep.</span>`
      : fm.deps.length > 0
        ? `<span class="chip chip-deps-ok" title="Todas las dependencias están hechas">${fm.deps.length} dep. ✓</span>`
        : '';

  const areasHtml = fm.area
    .map((area) => `<span class="chip chip-area">${escapeHtmlText(area)}</span>`)
    .join('');

  return {
    liveDot,
    criticalBadge,
    epicBadge,
    prBadge,
    depsBadge,
    areasHtml,
    dorBadge: renderDorBadge(card),
  };
}

/** Determina si la tarjeta corresponde a un ticket crítico según `critical` y `tdd.criticalAreas`. */
export function isCardCritical(card: TicketCardDto, config?: BacklogConfig | null): boolean {
  const fm = card.frontmatter;
  if (fm.critical === true) {
    return true;
  }
  if (fm.critical === false) {
    return false;
  }
  if (card.dor && typeof card.dor.critical === 'boolean') {
    return card.dor.critical;
  }
  const criticalAreas = config?.tdd?.criticalAreas ?? [];
  return fm.area.some((area) => criticalAreas.includes(area));
}

/** Reglas de la Definition of Ready que incumple un ticket en `ready` (vacío si no aplica). */
export function failingDorRules(card: TicketCardDto): string[] {
  if (card.frontmatter.status !== 'ready' || !card.dor || card.dor.ready) {
    return [];
  }
  return card.dor.rules.filter((r) => !r.ok).map((r) => `${r.id}: ${r.message}`);
}

function renderDorBadge(card: TicketCardDto): string {
  const failing = failingDorRules(card);
  if (failing.length === 0) {
    return '';
  }
  return `<span class="chip chip-dor-warn" title="${escapeHtmlText(`Fails the Definition of Ready:\n${failing.join('\n')}`)}">⚠ DoR</span>`;
}

export function renderWipBadge(
  wip: NonNullable<NonNullable<PanelAppState['snapshot']>['wip']>,
): string {
  const over = wip.over.length > 0;
  const title = over
    ? `WIP over the limit: ${wip.over.map((v) => `${v.actorKey ?? 'total'} ${v.active.length}/${v.limit}`).join(', ')}`
    : `Active tickets (planning, plan-review, in-progress). Max ${wip.maxActivePerActor} per actor.`;
  return `<span class="wip-badge${over ? ' is-over' : ''}" title="${escapeHtmlText(title)}">WIP ${wip.active}/${wip.maxActive}</span>`;
}

export function renderKanbanCard(card: TicketCardDto, state: PanelAppState): string {
  const fm = card.frontmatter;
  const isFocused = state.focusedTicketId === fm.id;
  const isSelected = state.selectedTicketId === fm.id;
  const isDragging = state.draggingTicketId === fm.id;

  const classes = [
    'kanban-card',
    `prio-${fm.priority}`,
    isFocused ? 'is-focused' : '',
    isSelected ? 'is-selected' : '',
    isDragging ? 'is-dragging' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const { liveDot, criticalBadge, epicBadge, prBadge, depsBadge, areasHtml, dorBadge } =
    buildTicketBadges(card, state);

  return `
    <article
      class="${classes}"
      draggable="true"
      tabindex="0"
      data-ticket-id="${escapeHtmlText(fm.id)}"
      aria-label="${escapeHtmlText(`${fm.id} ${fm.title}`)}"
    >
      <div class="card-top">
        <div class="card-id-group">
          <span class="card-id">${escapeHtmlText(fm.id)}</span>
          <span class="prio-dot prio-${fm.priority}" title="Prioridad ${PRIORITY_LABELS[fm.priority]}"></span>
        </div>
        ${liveDot}
      </div>
      <h3 class="card-title">${escapeHtmlText(fm.title)}</h3>
      <div class="card-meta">
        <span class="chip chip-agent" title="${escapeHtmlText(formatRoleTooltip(fm.role, state.snapshot?.config))}">
          ${renderRoleIconSvg(fm.role)}
          <span>${escapeHtmlText(formatRoleLabel(fm.role))}</span>
        </span>
        <span class="chip chip-size">${escapeHtmlText(fm.size)}</span>
        ${criticalBadge}
        ${epicBadge}
        ${areasHtml}
        ${prBadge}
        ${depsBadge}
        ${dorBadge}
      </div>
    </article>
  `;
}

export function renderCompactListRow(card: TicketCardDto, state: PanelAppState): string {
  const fm = card.frontmatter;
  const isFocused = state.focusedTicketId === fm.id;
  const isSelected = state.selectedTicketId === fm.id;

  const classes = [
    'list-row',
    `prio-${fm.priority}`,
    isFocused ? 'is-focused' : '',
    isSelected ? 'is-selected' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const { liveDot, criticalBadge, epicBadge, prBadge, depsBadge, dorBadge } = buildTicketBadges(
    card,
    state,
  );

  return `
    <article
      class="${classes}"
      tabindex="0"
      data-ticket-id="${escapeHtmlText(fm.id)}"
      aria-label="${escapeHtmlText(`${fm.id} ${fm.title}`)}"
    >
      <div class="list-row-line1">
        <span class="prio-dot prio-${fm.priority}" title="Prioridad ${PRIORITY_LABELS[fm.priority]}"></span>
        <span class="card-id">${escapeHtmlText(fm.id)}</span>
        <span class="list-row-title">${escapeHtmlText(fm.title)}</span>
        ${liveDot}
      </div>
      <div class="list-row-line2">
        <span class="chip chip-agent" title="${escapeHtmlText(formatRoleTooltip(fm.role, state.snapshot?.config))}">
          ${renderRoleIconSvg(fm.role)}
          <span>${escapeHtmlText(formatRoleLabel(fm.role))}</span>
        </span>
        <span class="chip chip-size">${escapeHtmlText(fm.size)}</span>
        ${criticalBadge}
        ${epicBadge}
        ${prBadge}
        ${depsBadge}
        ${dorBadge}
      </div>
    </article>
  `;
}
