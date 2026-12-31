import type {
  AllowedTransitionOption,
  BacklogConfig,
  SupportedStatusLanguage,
  TicketStatus,
} from '@loomwork/core';
import type { TicketCardDto } from '../protocol/index.ts';
import { escapeHtmlText, formatRoleLabel, formatRoleTooltip, renderRoleIconSvg } from './icons.ts';
import { getPanelStrings, translateDorRuleMessage } from '../i18n/index.ts';
import { resolveStateLanguage, type PanelAppState } from '../state/index.ts';

export function getColumnDropEvaluation(
  draggedCard: TicketCardDto,
  targetStatus: TicketStatus,
  language?: SupportedStatusLanguage | null,
): { allowed: boolean; reason: string; spec?: AllowedTransitionOption['spec'] } {
  const t = getPanelStrings(language);
  const fromStatus = draggedCard.frontmatter.status;
  if (fromStatus === targetStatus) {
    return { allowed: false, reason: t.drag.alreadyInColumn };
  }
  const match = draggedCard.allowedTransitions.find((item) => item.to === targetStatus);
  if (!match) {
    return {
      allowed: false,
      reason: `${t.drag.transitionNotAllowedPrefix} "${fromStatus}" → "${targetStatus}".`,
    };
  }
  if (!match.allowed) {
    return {
      allowed: false,
      reason: match.reason ?? t.drag.transitionNotAllowedCore,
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
  const language = resolveStateLanguage(state);
  const t = getPanelStrings(language);
  const fm = card.frontmatter;
  const agentLabel = card.liveAgent
    ? (t.agentStates[card.liveAgent.state] ?? card.liveAgent.label)
    : '';
  const liveDot = card.liveAgent
    ? `<span class="live-agent-pill tone-${card.liveAgent.tone}" title="${escapeHtmlText(`${card.liveAgent.title ?? formatRoleLabel(fm.role, language)}: ${agentLabel}`)}"><span class="live-dot ${card.liveAgent.pulse ? 'is-pulsing' : ''}"></span><span>${escapeHtmlText(agentLabel)}</span></span>`
    : '';

  const criticalBadge = isCardCritical(card, state.snapshot?.config)
    ? `<span class="chip chip-critical" title="${escapeHtmlText(t.common.criticalTooltip)}">${escapeHtmlText(t.common.critical)}</span>`
    : '';

  const epicSummary = fm.epic ? state.snapshot?.epics?.find((e) => e.id === fm.epic) : undefined;
  const epicBadge = fm.epic
    ? `<span class="chip chip-epic" title="${escapeHtmlText(epicSummary ? `${fm.epic}: ${epicSummary.title}` : fm.epic)}">${escapeHtmlText(fm.epic)}</span>`
    : '';

  const prLabel = card.prStatus ? (t.prStates[card.prStatus.state] ?? card.prStatus.label) : '';
  const prBadge = fm.pr
    ? `<span class="chip chip-pr pr-${card.prStatus?.state ?? 'open'}" title="PR #${fm.pr}${card.prStatus ? ` (${escapeHtmlText(prLabel)})` : ''}">#${fm.pr}${card.prStatus ? ` · ${escapeHtmlText(prLabel)}` : ''}</span>`
    : '';

  const depsBadge =
    card.pendingDepsCount > 0
      ? `<span class="chip chip-deps-pending" title="${escapeHtmlText(t.common.depsPendingTitle)}">${card.pendingDepsCount} ${escapeHtmlText(t.common.depShort)}</span>`
      : fm.deps.length > 0
        ? `<span class="chip chip-deps-ok" title="${escapeHtmlText(t.common.depsDoneTitle)}">${fm.deps.length} ${escapeHtmlText(t.common.depShort)} ✓</span>`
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
    dorBadge: renderDorBadge(card, language),
  };
}

/** Tells whether the card is a critical ticket according to `critical` and `tdd.criticalAreas`. */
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

/** Definition of Ready rules a ticket in `ready` does not meet (empty if not applicable). */
export function failingDorRules(
  card: TicketCardDto,
  language?: SupportedStatusLanguage | null,
): string[] {
  if (card.frontmatter.status !== 'ready' || !card.dor || card.dor.ready) {
    return [];
  }
  return card.dor.rules
    .filter((r) => !r.ok)
    .map((r) => `${r.id}: ${translateDorRuleMessage(r, language)}`);
}

function renderDorBadge(card: TicketCardDto, language?: SupportedStatusLanguage | null): string {
  const failing = failingDorRules(card, language);
  if (failing.length === 0) {
    return '';
  }
  const t = getPanelStrings(language);
  return `<span class="chip chip-dor-warn" title="${escapeHtmlText(`${t.card.dorWarnTitle}\n${failing.join('\n')}`)}">⚠ DoR</span>`;
}

export function renderWipBadge(
  wip: NonNullable<NonNullable<PanelAppState['snapshot']>['wip']>,
  language?: SupportedStatusLanguage | null,
): string {
  const t = getPanelStrings(language);
  const over = wip.over.length > 0;
  const title = over
    ? `${t.card.wipOverPrefix} ${wip.over.map((v) => `${v.actorKey ?? t.common.total} ${v.active.length}/${v.limit}`).join(', ')}`
    : `${t.card.wipActiveHintPrefix} ${wip.maxActivePerActor} ${t.card.wipActiveHintSuffix}`;
  return `<span class="wip-badge${over ? ' is-over' : ''}" title="${escapeHtmlText(title)}">WIP ${wip.active}/${wip.maxActive}</span>`;
}

export function renderKanbanCard(card: TicketCardDto, state: PanelAppState): string {
  const language = resolveStateLanguage(state);
  const t = getPanelStrings(language);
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
      ${state.readOnly ? '' : 'draggable="true"'}
      tabindex="0"
      data-ticket-id="${escapeHtmlText(fm.id)}"
      aria-label="${escapeHtmlText(`${fm.id} ${fm.title}`)}"
    >
      <div class="card-top">
        <div class="card-id-group">
          <span class="card-id">${escapeHtmlText(fm.id)}</span>
          <span class="prio-dot prio-${fm.priority}" title="${escapeHtmlText(`${t.card.priorityTitlePrefix} ${t.priorities[fm.priority]}`)}"></span>
        </div>
        ${liveDot}
      </div>
      <h3 class="card-title">${escapeHtmlText(fm.title)}</h3>
      <div class="card-meta">
        <span class="chip chip-agent" title="${escapeHtmlText(formatRoleTooltip(fm.role, state.snapshot?.config, language))}">
          ${renderRoleIconSvg(fm.role)}
          <span>${escapeHtmlText(formatRoleLabel(fm.role, language))}</span>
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
  const language = resolveStateLanguage(state);
  const t = getPanelStrings(language);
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
        <span class="prio-dot prio-${fm.priority}" title="${escapeHtmlText(`${t.card.priorityTitlePrefix} ${t.priorities[fm.priority]}`)}"></span>
        <span class="card-id">${escapeHtmlText(fm.id)}</span>
        <span class="list-row-title">${escapeHtmlText(fm.title)}</span>
        ${liveDot}
      </div>
      <div class="list-row-line2">
        <span class="chip chip-agent" title="${escapeHtmlText(formatRoleTooltip(fm.role, state.snapshot?.config, language))}">
          ${renderRoleIconSvg(fm.role)}
          <span>${escapeHtmlText(formatRoleLabel(fm.role, language))}</span>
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
