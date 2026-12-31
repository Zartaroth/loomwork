import type { TicketStatus } from '@loomwork/core';
import {
  filterTickets,
  groupTicketsByStatus,
  KANBAN_STATUS_ORDER,
  resolveViewMode,
} from '../domain/index.ts';
import { renderFiltersBar, renderPhaseBar } from './board-toolbar.ts';
import { getColumnDropEvaluation, renderKanbanCard, renderWipBadge } from './card-view.ts';
import { escapeHtmlText, getColumnLabel, renderExpandIconSvg, STATUS_META } from './icons.ts';
import { getPanelStrings } from '../i18n/index.ts';
import { renderCompactListHtml } from './list-view.ts';
import { renderNoLoomworkHtml } from './no-loomwork-view.ts';
import { findTicketCard, type PanelAppState } from '../state/index.ts';

export function renderBoardHtml(state: PanelAppState): string {
  const viewMode = resolveViewMode(state.surface, state.viewportWidth);
  const snapshot = state.snapshot;
  const language = snapshot?.language;
  const t = getPanelStrings(language);
  const proposalsCount =
    snapshot?.tickets.filter((item) => item.frontmatter.status === 'proposed').length ?? 0;

  const openBoardBtn =
    state.surface !== 'editor' && state.capabilities.openBoard
      ? `<button
          type="button"
          id="btn-open-board"
          class="btn btn-secondary btn-sm btn-open-board"
          title="${escapeHtmlText(t.board.openBoardTitle)}"
          aria-label="${escapeHtmlText(t.board.openBoardAria)}"
          ${snapshot?.status !== 'ready' ? 'disabled' : ''}
        >
          ${renderExpandIconSvg()}
          <span class="btn-open-board-label">${escapeHtmlText(t.board.openBoardLabel)}</span>
        </button>`
      : '';

  const headerHtml = `
    <header class="topbar">
      <div class="topbar-left">
        <div class="brand">
          <span class="brand-title">${escapeHtmlText(t.board.brandTitle)}</span>
          ${
            snapshot?.status === 'ready'
              ? `<span class="repo-badge" title="${escapeHtmlText(snapshot.backlogDir ?? '')}">${snapshot.source === 'setting' ? escapeHtmlText(`${t.board.manualPath}: ${snapshot.config?.project.name ?? 'backlog'}`) : escapeHtmlText(snapshot.config?.project.name ?? 'backlog')}</span>`
              : ''
          }
          ${snapshot?.status === 'ready' && snapshot.wip ? renderWipBadge(snapshot.wip, language) : ''}
          ${
            snapshot && snapshot.checkIssuesCount > 0
              ? `<span class="badge-warn" title="${escapeHtmlText(t.board.warningsTitle)}">${snapshot.checkIssuesCount} ${escapeHtmlText(t.board.warningsSuffix)}</span>`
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
          <span>${escapeHtmlText(t.board.proposals)}</span>
          <span class="count-pill${proposalsCount > 0 ? ' is-accent' : ''}">${proposalsCount}</span>
        </button>
        ${
          state.readOnly || snapshot?.status === 'not-initialized'
            ? ''
            : `<button type="button" id="btn-new-ticket" class="btn btn-primary btn-sm" ${snapshot?.status !== 'ready' ? 'disabled' : ''}>
          ${escapeHtmlText(t.board.newTicket)}
        </button>`
        }
        ${openBoardBtn}
        <button type="button" id="btn-refresh" class="btn btn-ghost btn-icon" title="${escapeHtmlText(t.board.refreshTitle)}" aria-label="${escapeHtmlText(t.board.refreshAria)}">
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

  if (!snapshot && state.fatalMessage) {
    return `
      ${headerHtml}
      <section class="empty-screen">
        <div class="empty-card">
          <h2>${escapeHtmlText(t.board.loadErrorHeading)}</h2>
          <p>${escapeHtmlText(state.fatalMessage)}</p>
          <div class="empty-actions">
            <button type="button" id="btn-retry-load" class="btn btn-primary btn-sm">${escapeHtmlText(t.board.retry)}</button>
          </div>
        </div>
      </section>
    `;
  }

  if (snapshot?.status === 'not-initialized' && snapshot.project !== undefined) {
    return `
      ${headerHtml}
      ${renderNoLoomworkHtml(snapshot, Boolean(state.capabilities.openProjectBoard))}
    `;
  }

  if (!snapshot || snapshot.status !== 'ready') {
    const isError = snapshot?.status === 'error';
    return `
      ${headerHtml}
      <section class="empty-screen">
        <div class="empty-card">
          <h2>${escapeHtmlText(isError ? t.board.loadErrorHeading : t.board.notInitializedHeading)}</h2>
          <p>${escapeHtmlText(snapshot?.errorMessage ?? t.board.notInitializedBody)}</p>
          <div class="empty-actions">
            <button type="button" id="btn-retry-load" class="btn btn-primary btn-sm">${escapeHtmlText(t.board.retry)}</button>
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
            <strong>${escapeHtmlText(t.board.dragRejected)} (${escapeHtmlText(state.rejectedDrag.ticketId)}: ${escapeHtmlText(getColumnLabel(state.rejectedDrag.from, snapshot.config, language))} → ${escapeHtmlText(getColumnLabel(state.rejectedDrag.to, snapshot.config, language))})</strong>
            <span>${escapeHtmlText(state.rejectedDrag.reason)}</span>
          </div>
          <button type="button" class="btn-close-banner" data-dismiss-banner="drag" aria-label="${escapeHtmlText(t.board.dismissBannerAria)}">×</button>
        </div>`
      : '',
    state.errorBanner
      ? `<div class="banner banner-danger" role="alert">
          <div class="banner-body">
            <strong>${escapeHtmlText(t.board.operationRejected)}</strong>
            <span>${escapeHtmlText(state.errorBanner)}</span>
          </div>
          <button type="button" class="btn-close-banner" data-dismiss-banner="error" aria-label="${escapeHtmlText(t.board.dismissBannerAria)}">×</button>
        </div>`
      : '',
  ].join('');

  const noMatches =
    snapshot.tickets.length > 0 && filtered.length === 0
      ? `<div class="empty-filtered">
          <p>${escapeHtmlText(t.board.noFilterMatches)}</p>
          <button type="button" id="btn-reset-empty" class="btn btn-secondary btn-sm">${escapeHtmlText(t.board.resetFilters)}</button>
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
    const colLabel = getColumnLabel(status, snapshot.config, language);
    const items = grouped[status];
    const isCollapsed = status === 'discarded' && !state.discardedExpanded;

    let dropClass = '';
    let dropOverlay = '';
    if (draggedCard) {
      const evalRes = getColumnDropEvaluation(draggedCard, status, language);
      if (draggedCard.frontmatter.status === status) {
        dropClass = 'drop-origin';
      } else if (evalRes.allowed) {
        dropClass = state.dragOverColumn === status ? 'drop-allowed is-over' : 'drop-allowed';
        const hint = evalRes.spec?.requiresReason
          ? t.drag.dropAskReason
          : evalRes.spec?.requiresPr
            ? t.drag.dropAskPr
            : t.drag.dropHere;
        dropOverlay = `<div class="drop-hint drop-hint-ok">${escapeHtmlText(hint)}</div>`;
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
          aria-label="${escapeHtmlText(`${t.board.collapsedColAriaPrefix} ${colLabel} ${t.board.collapsedColAriaSuffix}`)}"
        >
          <button
            type="button"
            id="btn-toggle-discarded"
            class="collapsed-rail"
            title="${escapeHtmlText(`${t.board.expandColTitlePrefix} ${colLabel} (${items.length})`)}"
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
        : `<div class="col-empty">${escapeHtmlText(t.common.noTickets)}</div>`;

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
                ? `<button type="button" id="btn-toggle-discarded" class="btn btn-ghost btn-xs" title="${escapeHtmlText(t.board.collapseColTitle)}">${escapeHtmlText(t.board.collapseCol)}</button>`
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
