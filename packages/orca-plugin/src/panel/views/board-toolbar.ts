import {
  computePhaseSummaries,
  countActiveDropdownFilters,
  filterTickets,
  getConfiguredPanelRoles,
  PANEL_TICKET_PRIORITIES,
  PANEL_TICKET_TYPES,
  type BoardViewMode,
} from '../../domain/index.ts';
import {
  escapeHtmlText,
  formatRoleLabel,
  getColumnLabel,
  PRIORITY_LABELS,
  renderFilterIconSvg,
  STATUS_META,
} from '../icons.ts';
import type { PanelAppState } from '../state.ts';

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
  const f = state.filters;
  const roles = getConfiguredPanelRoles(state.snapshot?.config);
  const roleOpts = roles
    .map(
      (r) =>
        `<option value="${escapeHtmlText(r)}"${f.role === r ? ' selected' : ''}>${escapeHtmlText(formatRoleLabel(r))}</option>`,
    )
    .join('');
  const areaOpts = (state.snapshot?.config?.fields.areas ?? [])
    .map((a) => `<option value="${a}"${f.area === a ? ' selected' : ''}>${a}</option>`)
    .join('');
  const typeOpts = PANEL_TICKET_TYPES.map(
    (t) => `<option value="${t}"${f.type === t ? ' selected' : ''}>${t}</option>`,
  ).join('');
  const prioOpts = PANEL_TICKET_PRIORITIES.map(
    (p) =>
      `<option value="${p}"${f.priority === p ? ' selected' : ''}>${PRIORITY_LABELS[p]}</option>`,
  ).join('');

  return `
    <select id="filter-role" class="select" aria-label="Filter by role">
      <option value="all">Rol: Todos</option>
      ${roleOpts}
    </select>
    <select id="filter-area" class="select" aria-label="Filter by area">
      <option value="all">Area: All</option>
      ${areaOpts}
    </select>
    <select id="filter-type" class="select" aria-label="Filter by type">
      <option value="all">Tipo: Todos</option>
      ${typeOpts}
    </select>
    <select id="filter-priority" class="select" aria-label="Filter by priority">
      <option value="all">Prioridad: Todas</option>
      ${prioOpts}
    </select>
  `;
}

function renderSearchInputHtml(state: PanelAppState, compact: boolean): string {
  return `
    <div class="search-wrap">
      <input
        id="board-search"
        type="search"
        class="input search-input"
        value="${escapeHtmlText(state.filters.search)}"
        placeholder="${compact ? 'Search tickets…' : 'Search by ID, title, branch or spec…'}"
        aria-label="Buscar tickets"
      />
      <kbd class="kbd-hint">/</kbd>
    </div>
  `;
}

export function renderFiltersBar(state: PanelAppState, viewMode: BoardViewMode): string {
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
            title="Mostrar u ocultar filtros"
          >
            ${renderFilterIconSvg()}
            <span>Filtros</span>
            ${activeDropdowns > 0 ? `<span class="count-pill is-accent">${activeDropdowns}</span>` : ''}
          </button>
          ${
            activeAny
              ? '<button type="button" id="btn-clear-filters" class="btn btn-ghost btn-sm" title="Limpiar filtros">Limpiar</button>'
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
          ? '<button type="button" id="btn-clear-filters" class="btn btn-ghost btn-sm">Limpiar</button>'
          : ''
      }
      <div class="shortcuts-legend" title="Keyboard shortcuts">
        <span><kbd>n</kbd> nuevo</span>
        <span><kbd>j</kbd>/<kbd>k</kbd> navegar</span>
        <span><kbd>↵</kbd> abrir</span>
      </div>
    </div>
  `;
}

export function renderPhaseBar(state: PanelAppState): string {
  const snapshot = state.snapshot;
  if (!snapshot || !snapshot.config) {
    return '';
  }
  const filteredWithoutPhase = filterTickets(snapshot.tickets, state.filters, {
    includePhase: false,
  });
  const summaries = computePhaseSummaries(filteredWithoutPhase, snapshot.config.phases);
  const activeSummary =
    summaries.find((item) => item.phase === state.filters.phase) ?? summaries[0];

  const tabsHtml = summaries
    .map((summary) => {
      const isActive = summary.phase === state.filters.phase;
      const phaseValue =
        summary.phase === 'all' ? 'all' : summary.phase === null ? 'null' : String(summary.phase);
      return `
        <button
          type="button"
          class="phase-tab${isActive ? ' is-active' : ''}"
          data-phase-select="${phaseValue}"
          title="${escapeHtmlText(summary.label)}"
        >
          <span>${escapeHtmlText(summary.shortLabel)}</span>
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
            `<span class="status-pill tone-${STATUS_META[s].tone}">${escapeHtmlText(getColumnLabel(s, snapshot.config))}: ${activeCounts[s]}</span>`,
        )
        .join('')
    : '';

  return `
    <div class="phase-strip">
      <div class="phase-tabs" role="tablist" aria-label="Project phases">
        ${tabsHtml}
      </div>
      ${
        activeSummary
          ? `
        <div class="phase-progress-wrap">
          <div class="phase-progress-meta">
            <span class="phase-progress-label">${escapeHtmlText(activeSummary.label)}</span>
            <span class="phase-progress-pct">${activeSummary.percent}% completado</span>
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
