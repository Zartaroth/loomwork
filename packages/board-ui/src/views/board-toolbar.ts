import {
  computePhaseSummaries,
  countActiveDropdownFilters,
  filterTickets,
  getConfiguredPanelRoles,
  PANEL_TICKET_PRIORITIES,
  PANEL_TICKET_TYPES,
  type BoardViewMode,
} from '../domain/index.ts';
import {
  escapeHtmlText,
  formatRoleLabel,
  getColumnLabel,
  renderFilterIconSvg,
  STATUS_META,
} from './icons.ts';
import { getPanelStrings } from '../i18n/index.ts';
import { resolveStateLanguage, type PanelAppState } from '../state/index.ts';

function hasAnyFilter(state: PanelAppState): boolean {
  const f = state.filters;
  return (
    f.role !== 'all' ||
    f.area !== 'all' ||
    f.type !== 'all' ||
    f.priority !== 'all' ||
    f.search.trim().length > 0
  );
}

function renderFilterSelectsHtml(state: PanelAppState): string {
  const language = resolveStateLanguage(state);
  const t = getPanelStrings(language);
  const f = state.filters;
  const roles = getConfiguredPanelRoles(state.snapshot?.config);
  const roleOpts = roles
    .map(
      (r) =>
        `<option value="${escapeHtmlText(r)}"${f.role === r ? ' selected' : ''}>${escapeHtmlText(formatRoleLabel(r, language))}</option>`,
    )
    .join('');
  const areaOpts = (state.snapshot?.config?.fields.areas ?? [])
    .map((a) => `<option value="${a}"${f.area === a ? ' selected' : ''}>${a}</option>`)
    .join('');
  const typeOpts = PANEL_TICKET_TYPES.map(
    (type) => `<option value="${type}"${f.type === type ? ' selected' : ''}>${type}</option>`,
  ).join('');
  const prioOpts = PANEL_TICKET_PRIORITIES.map(
    (p) =>
      `<option value="${p}"${f.priority === p ? ' selected' : ''}>${escapeHtmlText(t.priorities[p])}</option>`,
  ).join('');

  return `
    <select id="filter-role" class="select" aria-label="${escapeHtmlText(t.toolbar.roleFilterAria)}">
      <option value="all">${escapeHtmlText(t.toolbar.roleAll)}</option>
      ${roleOpts}
    </select>
    <select id="filter-area" class="select" aria-label="${escapeHtmlText(t.toolbar.areaFilterAria)}">
      <option value="all">${escapeHtmlText(t.toolbar.areaAll)}</option>
      ${areaOpts}
    </select>
    <select id="filter-type" class="select" aria-label="${escapeHtmlText(t.toolbar.typeFilterAria)}">
      <option value="all">${escapeHtmlText(t.toolbar.typeAll)}</option>
      ${typeOpts}
    </select>
    <select id="filter-priority" class="select" aria-label="${escapeHtmlText(t.toolbar.priorityFilterAria)}">
      <option value="all">${escapeHtmlText(t.toolbar.priorityAll)}</option>
      ${prioOpts}
    </select>
  `;
}

function renderSearchInputHtml(state: PanelAppState, compact: boolean): string {
  const t = getPanelStrings(resolveStateLanguage(state));
  return `
    <div class="search-wrap">
      <input
        id="board-search"
        type="search"
        class="input search-input"
        value="${escapeHtmlText(state.filters.search)}"
        placeholder="${escapeHtmlText(compact ? t.toolbar.searchPlaceholderCompact : t.toolbar.searchPlaceholderFull)}"
        aria-label="${escapeHtmlText(t.toolbar.searchAria)}"
      />
      <kbd class="kbd-hint">/</kbd>
    </div>
  `;
}

export function renderFiltersBar(state: PanelAppState, viewMode: BoardViewMode): string {
  const t = getPanelStrings(resolveStateLanguage(state));
  const activeAny = hasAnyFilter(state);
  const selectsHtml = renderFilterSelectsHtml(state);

  if (viewMode === 'list') {
    const activeDropdowns = countActiveDropdownFilters(state.filters);
    return `
      <div class="compact-filters-wrap">
        <div class="compact-filters-row">
          ${renderSearchInputHtml(state, true)}
          <button
            type="button"
            id="btn-toggle-filters"
            class="btn btn-secondary btn-sm btn-filters-toggle${state.compactFiltersOpen ? ' is-active' : ''}"
            aria-expanded="${state.compactFiltersOpen ? 'true' : 'false'}"
            title="${escapeHtmlText(t.toolbar.toggleFiltersTitle)}"
          >
            ${renderFilterIconSvg()}
            <span>${escapeHtmlText(t.toolbar.filtersButton)}</span>
            ${activeDropdowns > 0 ? `<span class="count-pill is-accent">${activeDropdowns}</span>` : ''}
          </button>
          ${
            activeAny
              ? `<button type="button" id="btn-clear-filters" class="btn btn-ghost btn-sm" title="${escapeHtmlText(t.toolbar.clearFiltersTitle)}">${escapeHtmlText(t.toolbar.clearFilters)}</button>`
              : ''
          }
        </div>
        ${
          state.compactFiltersOpen ? `<div class="compact-filters-drawer">${selectsHtml}</div>` : ''
        }
      </div>
    `;
  }

  return `
    <div class="filters-bar">
      ${renderSearchInputHtml(state, false)}
      ${selectsHtml}
      ${
        activeAny
          ? `<button type="button" id="btn-clear-filters" class="btn btn-ghost btn-sm">${escapeHtmlText(t.toolbar.clearFilters)}</button>`
          : ''
      }
      <div class="shortcuts-legend" title="${escapeHtmlText(t.toolbar.shortcutsTitle)}">
        <span><kbd>n</kbd> ${escapeHtmlText(t.toolbar.shortcutNew)}</span>
        <span><kbd>j</kbd>/<kbd>k</kbd> ${escapeHtmlText(t.toolbar.shortcutNavigate)}</span>
        <span><kbd>↵</kbd> ${escapeHtmlText(t.toolbar.shortcutOpen)}</span>
      </div>
    </div>
  `;
}

export function renderPhaseBar(state: PanelAppState): string {
  const snapshot = state.snapshot;
  if (!snapshot || !snapshot.config) {
    return '';
  }
  const language = resolveStateLanguage(state);
  const t = getPanelStrings(language);
  const filteredWithoutPhase = filterTickets(snapshot.tickets, state.filters, {
    includePhase: false,
  });
  const summaries = computePhaseSummaries(filteredWithoutPhase, snapshot.config.phases);
  const activeSummary =
    summaries.find((item) => item.phase === state.filters.phase) ?? summaries[0];
  const phaseById = new Map(snapshot.config.phases.map((p) => [p.id, p]));

  const formatPhaseLabels = (phase: (typeof summaries)[number]['phase']) => {
    if (phase === 'all') {
      return { label: t.common.allPhases, shortLabel: t.common.allPhasesShort };
    }
    if (phase === null) {
      return { label: t.common.noPhase, shortLabel: t.common.noPhase };
    }
    const cfgPhase = phaseById.get(phase);
    return {
      label: `${t.common.phase} ${phase}${cfgPhase ? ` · ${cfgPhase.name}` : ''}`,
      shortLabel: `${t.common.phaseShortPrefix}${phase}`,
    };
  };

  const tabsHtml = summaries
    .map((summary) => {
      const isActive = summary.phase === state.filters.phase;
      const phaseValue =
        summary.phase === 'all' ? 'all' : summary.phase === null ? 'null' : String(summary.phase);
      const labels = formatPhaseLabels(summary.phase);
      return `
        <button
          type="button"
          role="tab"
          aria-selected="${isActive ? 'true' : 'false'}"
          class="phase-tab${isActive ? ' is-active' : ''}"
          data-phase-select="${phaseValue}"
          title="${escapeHtmlText(labels.label)}"
        >
          <span>${escapeHtmlText(labels.shortLabel)}</span>
          <span class="phase-count">${summary.doneCount}/${summary.total}</span>
        </button>
      `;
    })
    .join('');

  const activeCounts = activeSummary?.countsByStatus;
  const breakdownHtml = activeCounts
    ? (['ready', 'planning', 'plan-review', 'in-progress', 'blocked', 'in-review', 'done'] as const)
        .filter((s) => activeCounts[s] > 0)
        .map(
          (s) =>
            `<span class="status-pill tone-${STATUS_META[s].tone}">${escapeHtmlText(getColumnLabel(s, snapshot.config, language))}: ${activeCounts[s]}</span>`,
        )
        .join('')
    : '';
  const activeLabels = activeSummary ? formatPhaseLabels(activeSummary.phase) : null;

  return `
    <div class="phase-strip">
      <div class="phase-tabs-wrap">
        <div class="phase-tabs" role="tablist" aria-label="${escapeHtmlText(t.toolbar.phasesAria)}">
          ${tabsHtml}
        </div>
      </div>
      ${
        activeSummary && activeLabels
          ? `
        <div class="phase-progress-wrap">
          <div class="phase-progress-meta">
            <span class="phase-progress-label">${escapeHtmlText(activeLabels.label)}</span>
            <span class="phase-progress-pct">${activeSummary.percent}${escapeHtmlText(t.toolbar.completedSuffix)}</span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuenow="${activeSummary.percent}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-fill" style="width: ${activeSummary.percent}%"></div>
          </div>
          ${breakdownHtml ? `<div class="phase-breakdown">${breakdownHtml}</div>` : ''}
        </div>`
          : ''
      }
    </div>
  `;
}
