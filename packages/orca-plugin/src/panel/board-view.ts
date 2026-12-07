import type { TicketStatus } from '../../vendor/backlog-core.d.mts';
import {
  computePhaseSummaries,
  countActiveDropdownFilters,
  filterTickets,
  groupTicketsByStatus,
  KANBAN_STATUS_ORDER,
  resolveViewMode,
  type BoardViewMode,
} from '../domain/board-logic.ts';
import {
  getConfiguredPanelRoles,
  PANEL_TICKET_PRIORITIES,
  PANEL_TICKET_TYPES,
} from '../domain/constants.ts';
import { getColumnDropEvaluation, renderKanbanCard, renderWipBadge } from './card-view.ts';
import {
  escapeHtmlText,
  formatRoleLabel,
  getColumnLabel,
  PRIORITY_LABELS,
  renderExpandIconSvg,
  renderFilterIconSvg,
  STATUS_META,
} from './icons.ts';
import { renderCompactListHtml } from './list-view.ts';
import { findTicketCard, type PanelAppState } from './state.ts';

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
    <select id="filter-role" class="select" aria-label="Filtrar por rol">
      <option value="all">Rol: Todos</option>
      ${roleOpts}
    </select>
    <select id="filter-area" class="select" aria-label="Filtrar por área">
      <option value="all">Área: Todas</option>
      ${areaOpts}
    </select>
    <select id="filter-type" class="select" aria-label="Filtrar por tipo">
      <option value="all">Tipo: Todos</option>
      ${typeOpts}
    </select>
    <select id="filter-priority" class="select" aria-label="Filtrar por prioridad">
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
        placeholder="${compact ? 'Buscar tickets…' : 'Buscar por ID, título, rama o spec…'}"
        aria-label="Buscar tickets"
      />
      <kbd class="kbd-hint">/</kbd>
    </div>
  `;
}

function renderFiltersBar(state: PanelAppState, viewMode: BoardViewMode): string {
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
      <div class="shortcuts-legend" title="Atajos de teclado">
        <span><kbd>n</kbd> nuevo</span>
        <span><kbd>j</kbd>/<kbd>k</kbd> navegar</span>
        <span><kbd>↵</kbd> abrir</span>
      </div>
    </div>
  `;
}

function renderPhaseBar(state: PanelAppState): string {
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
      <div class="phase-tabs" role="tablist" aria-label="Fases del proyecto">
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

export function renderBoardHtml(state: PanelAppState): string {
  const viewMode = resolveViewMode(state.surface, state.viewportWidth);
  const snapshot = state.snapshot;
  const proposalsCount =
    snapshot?.tickets.filter((item) => item.frontmatter.status === 'proposed').length ?? 0;

  const openBoardBtn =
    state.surface === 'panel'
      ? `<button
          type="button"
          id="btn-open-board"
          class="btn btn-secondary btn-sm btn-open-board"
          title="Abrir en grande (pestaña)"
          aria-label="Abrir en grande"
          ${snapshot?.status !== 'ready' ? 'disabled' : ''}
        >
          ${renderExpandIconSvg()}
          <span class="btn-open-board-label">Abrir en grande</span>
        </button>`
      : '';

  const headerHtml = `
    <header class="topbar">
      <div class="topbar-left">
        <div class="brand">
          <span class="brand-title">Backlog</span>
          ${
            snapshot?.status === 'ready'
              ? `<span class="repo-badge" title="${escapeHtmlText(snapshot.backlogDir ?? '')}">${snapshot.source === 'setting' ? 'Ruta manual' : escapeHtmlText(snapshot.config?.project.name ?? 'backlog')}</span>`
              : ''
          }
          ${snapshot?.status === 'ready' && snapshot.wip ? renderWipBadge(snapshot.wip) : ''}
          ${
            snapshot && snapshot.checkIssuesCount > 0
              ? `<span class="badge-warn" title="Problemas detectados por backlog check">${snapshot.checkIssuesCount} avisos</span>`
              : ''
          }
        </div>
      </div>
      <div class="topbar-actions">
        <button
          type="button"
          id="btn-proposals"
          class="btn btn-secondary btn-sm${state.proposalsOpen ? ' is-active' : ''}"
        >
          <span>Propuestas</span>
          <span class="count-pill${proposalsCount > 0 ? ' is-accent' : ''}">${proposalsCount}</span>
        </button>
        <button type="button" id="btn-new-ticket" class="btn btn-primary btn-sm" ${snapshot?.status !== 'ready' ? 'disabled' : ''}>
          + Nuevo
        </button>
        ${openBoardBtn}
        <button type="button" id="btn-refresh" class="btn btn-ghost btn-icon" title="Actualizar backlog" aria-label="Actualizar">
          ↻
        </button>
      </div>
    </header>
  `;

  if (state.loading && !snapshot) {
    return `
      ${headerHtml}
      <div class="skeleton-board">
        ${Array.from({ length: viewMode === 'list' ? 2 : 4 })
          .map(
            () => `
          <div class="skeleton-col">
            <div class="skeleton-line w-60"></div>
            <div class="skeleton-card"></div>
            <div class="skeleton-card"></div>
          </div>`,
          )
          .join('')}
      </div>
    `;
  }

  if (!snapshot || snapshot.status !== 'ready') {
    const isError = snapshot?.status === 'error';
    return `
      ${headerHtml}
      <section class="empty-screen">
        <div class="empty-card">
          <h2>${isError ? 'No se pudo cargar el backlog' : 'Backlog no inicializado'}</h2>
          <p>${escapeHtmlText(snapshot?.errorMessage ?? 'Abre un workspace de Fivold con .backlog/ inicializado (pnpm backlog init) o configura una ruta en Ajustes → Fivold Backlog → backlogPath.')}</p>
          <div class="empty-actions">
            <button type="button" id="btn-retry-load" class="btn btn-primary btn-sm">Reintentar</button>
          </div>
        </div>
      </section>
    `;
  }

  const filtered = filterTickets(snapshot.tickets, state.filters);
  const grouped = groupTicketsByStatus(filtered);
  const draggedCard = findTicketCard(state, state.draggingTicketId);

  const bannersHtml = [
    state.rejectedDrag
      ? `<div class="banner banner-danger" role="alert">
          <div class="banner-body">
            <strong>Arrastre rechazado (${escapeHtmlText(state.rejectedDrag.ticketId)}: ${escapeHtmlText(getColumnLabel(state.rejectedDrag.from, snapshot.config))} → ${escapeHtmlText(getColumnLabel(state.rejectedDrag.to, snapshot.config))})</strong>
            <span>${escapeHtmlText(state.rejectedDrag.reason)}</span>
          </div>
          <button type="button" class="btn-close-banner" data-dismiss-banner="drag" aria-label="Cerrar aviso">×</button>
        </div>`
      : '',
    state.errorBanner
      ? `<div class="banner banner-danger" role="alert">
          <div class="banner-body">
            <strong>Operación rechazada</strong>
            <span>${escapeHtmlText(state.errorBanner)}</span>
          </div>
          <button type="button" class="btn-close-banner" data-dismiss-banner="error" aria-label="Cerrar aviso">×</button>
        </div>`
      : '',
  ].join('');

  const noMatches =
    snapshot.tickets.length > 0 && filtered.length === 0
      ? `<div class="empty-filtered">
          <p>Ningún ticket coincide con los filtros actuales.</p>
          <button type="button" id="btn-reset-empty" class="btn btn-secondary btn-sm">Restablecer filtros</button>
        </div>`
      : '';

  if (viewMode === 'list') {
    return `
      ${headerHtml}
      ${renderPhaseBar(state)}
      ${renderFiltersBar(state, viewMode)}
      ${bannersHtml}
      ${noMatches}
      ${renderCompactListHtml(state, grouped)}
    `;
  }

  const columnsHtml = KANBAN_STATUS_ORDER.map((status: TicketStatus) => {
    const meta = STATUS_META[status];
    const colLabel = getColumnLabel(status, snapshot.config);
    const items = grouped[status];
    const isCollapsed = status === 'discarded' && !state.discardedExpanded;

    let dropClass = '';
    let dropOverlay = '';
    if (draggedCard) {
      const evalRes = getColumnDropEvaluation(draggedCard, status);
      if (draggedCard.frontmatter.status === status) {
        dropClass = 'drop-origin';
      } else if (evalRes.allowed) {
        dropClass = state.dragOverColumn === status ? 'drop-allowed is-over' : 'drop-allowed';
        const hint = evalRes.spec?.requiresReason
          ? 'Soltar (pedirá motivo)'
          : evalRes.spec?.requiresPr
            ? 'Soltar (pedirá PR)'
            : 'Soltar aquí';
        dropOverlay = `<div class="drop-hint drop-hint-ok">${hint}</div>`;
      } else {
        dropClass = state.dragOverColumn === status ? 'drop-disabled is-over' : 'drop-disabled';
        dropOverlay = `<div class="drop-hint drop-hint-no" title="${escapeHtmlText(evalRes.reason)}">${escapeHtmlText(evalRes.reason)}</div>`;
      }
    }

    if (isCollapsed) {
      return `
        <section
          class="kanban-col is-collapsed ${dropClass}"
          data-status-col="${status}"
          aria-label="Columna ${escapeHtmlText(colLabel)} (plegada)"
        >
          <button
            type="button"
            id="btn-toggle-discarded"
            class="collapsed-rail"
            title="Expandir columna ${escapeHtmlText(colLabel)} (${items.length})"
          >
            <span class="col-count">${items.length}</span>
            <span class="collapsed-title">${escapeHtmlText(colLabel)}</span>
          </button>
        </section>
      `;
    }

    const cardsHtml =
      items.length > 0
        ? items.map((card) => renderKanbanCard(card, state)).join('')
        : '<div class="col-empty">Sin tickets</div>';

    return `
      <section class="kanban-col ${dropClass}" data-status-col="${status}" aria-label="${escapeHtmlText(colLabel)}">
        <div class="col-header">
          <div class="col-title-wrap">
            <span class="status-dot tone-${meta.tone}"></span>
            <h2 class="col-title">${escapeHtmlText(colLabel)}</h2>
          </div>
          <div class="col-header-right">
            <span class="col-count">${items.length}</span>
            ${
              status === 'discarded'
                ? '<button type="button" id="btn-toggle-discarded" class="btn btn-ghost btn-xs" title="Plegar columna">Plegar</button>'
                : ''
            }
          </div>
        </div>
        ${dropOverlay}
        <div class="col-cards">
          ${cardsHtml}
        </div>
      </section>
    `;
  }).join('');

  return `
    ${headerHtml}
    ${renderPhaseBar(state)}
    ${renderFiltersBar(state, viewMode)}
    ${bannersHtml}
    ${noMatches}
    <main class="kanban-board">
      ${columnsHtml}
    </main>
  `;
}
