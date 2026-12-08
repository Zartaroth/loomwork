import type { TicketStatus } from '../../../vendor/backlog-core.d.mts';
import {
  isListGroupCollapsed,
  KANBAN_STATUS_ORDER,
  type filterTickets,
} from '../../domain/index.ts';
import { renderCompactListRow } from './card-view.ts';
import { escapeHtmlText, getColumnLabel, renderChevronIconSvg, STATUS_META } from '../icons.ts';
import { getPanelStrings } from '../i18n/index.ts';
import type { PanelAppState } from '../state.ts';

export function renderCompactListHtml(
  state: PanelAppState,
  grouped: Record<TicketStatus, ReturnType<typeof filterTickets>>,
): string {
  const language = state.snapshot?.language;
  const t = getPanelStrings(language);
  const groupsHtml = KANBAN_STATUS_ORDER.map((status: TicketStatus) => {
    const meta = STATUS_META[status];
    const colLabel = getColumnLabel(status, state.snapshot?.config, language);
    const items = grouped[status];
    const isCollapsed = isListGroupCollapsed(status, state.collapsedListGroups);

    const rowsHtml = !isCollapsed
      ? items.length > 0
        ? `<div class="list-group-rows">${items.map((card) => renderCompactListRow(card, state)).join('')}</div>`
        : `<div class="list-group-empty">${escapeHtmlText(t.common.noTickets)}</div>`
      : '';

    return `
      <section
        class="list-group${isCollapsed ? ' is-collapsed' : ''}"
        data-status-group="${status}"
        aria-label="${escapeHtmlText(colLabel)}"
      >
        <button
          type="button"
          class="list-group-header"
          data-toggle-list-group="${status}"
          aria-expanded="${isCollapsed ? 'false' : 'true'}"
        >
          <span class="list-group-left">
            ${renderChevronIconSvg()}
            <span class="status-dot tone-${meta.tone}"></span>
            <span class="list-group-title">${escapeHtmlText(colLabel)}</span>
          </span>
          <span class="col-count">${items.length}</span>
        </button>
        ${rowsHtml}
      </section>
    `;
  }).join('');

  return `<main class="compact-list">${groupsHtml}</main>`;
}
