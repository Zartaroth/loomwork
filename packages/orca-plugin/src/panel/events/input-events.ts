import type { TicketId, TicketStatus } from '../../../vendor/backlog-core.d.mts';
import {
  filterTickets,
  groupTicketsByStatus,
  KANBAN_STATUS_ORDER,
  resolveViewMode,
} from '../../domain/index.ts';
import type { PanelUiState } from '../../protocol.ts';
import { applyDragStylesOnDom, clearDragStylesOnDom } from '../actions.ts';
import { getVisibleTicketOrder, type PanelAppState } from '../state.ts';

export function bindDragAndKeyboardEvents(
  root: HTMLElement,
  state: PanelAppState,
  handlers: {
    render: () => void;
    triggerTransition: (ticketId: TicketId, to: TicketStatus) => void;
    selectTicket: (ticketId: TicketId | null) => void;
    syncUiState: (patch: PanelUiState) => Promise<void>;
  },
): void {
  const { render, triggerTransition, selectTicket, syncUiState } = handlers;

  root.addEventListener('dragstart', (event) => {
    const cardEl = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      '.kanban-card[data-ticket-id]',
    );
    if (!cardEl) {
      return;
    }
    const ticketId = cardEl.dataset.ticketId as TicketId | undefined;
    if (!ticketId) {
      return;
    }
    state.draggingTicketId = ticketId;
    cardEl.classList.add('is-dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', ticketId);
    }
    requestAnimationFrame(() => applyDragStylesOnDom(root, state));
  });

  root.addEventListener('dragover', (event) => {
    const colEl = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-status-col]');
    if (!colEl || !state.draggingTicketId) {
      return;
    }
    event.preventDefault();
    const status = colEl.dataset.statusCol as TicketStatus | undefined;
    if (!status || state.dragOverColumn === status) {
      return;
    }
    state.dragOverColumn = status;
    for (const col of root.querySelectorAll<HTMLElement>('[data-status-col]')) {
      col.classList.toggle('is-over', col.dataset.statusCol === status);
    }
  });

  root.addEventListener('drop', (event) => {
    const colEl = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-status-col]');
    if (!colEl || !state.draggingTicketId) {
      return;
    }
    event.preventDefault();
    const targetStatus = colEl.dataset.statusCol as TicketStatus | undefined;
    const ticketId = state.draggingTicketId;
    state.draggingTicketId = null;
    state.dragOverColumn = null;
    clearDragStylesOnDom(root);
    if (targetStatus) {
      triggerTransition(ticketId, targetStatus);
    }
  });

  root.addEventListener('dragend', () => {
    state.draggingTicketId = null;
    state.dragOverColumn = null;
    clearDragStylesOnDom(root);
  });

  document.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement | null;
    const isTyping =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      Boolean(target?.isContentEditable);

    if (event.key === 'Escape') {
      if (state.modal.kind !== 'none') {
        state.modal = { kind: 'none' };
        render();
      } else if (state.selectedTicketId) {
        selectTicket(null);
      } else if (state.proposalsOpen) {
        state.proposalsOpen = false;
        void syncUiState({});
        render();
      } else if (isTyping && target) {
        target.blur();
      }
      return;
    }

    if (isTyping || state.modal.kind !== 'none') {
      return;
    }

    if (event.key === '/') {
      event.preventDefault();
      document.getElementById('board-search')?.focus();
      return;
    }

    if (event.key === 'n') {
      event.preventDefault();
      if (state.snapshot?.status === 'ready') {
        state.modal = { kind: 'create' };
        render();
      }
      return;
    }

    if (
      event.key === 'j' ||
      event.key === 'k' ||
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp'
    ) {
      if (!state.snapshot) {
        return;
      }
      event.preventDefault();
      const filtered = filterTickets(state.snapshot.tickets, state.filters);
      const grouped = groupTicketsByStatus(filtered);
      const mode = resolveViewMode(state.surface, state.viewportWidth);
      const order = getVisibleTicketOrder(grouped, KANBAN_STATUS_ORDER, {
        mode,
        discardedExpanded: state.discardedExpanded,
        collapsedListGroups: state.collapsedListGroups,
      });
      if (order.length === 0) {
        return;
      }
      const delta = event.key === 'j' || event.key === 'ArrowDown' ? 1 : -1;
      const currentIdx = state.focusedTicketId ? order.indexOf(state.focusedTicketId) : -1;
      const nextIdx =
        currentIdx === -1
          ? delta > 0
            ? 0
            : order.length - 1
          : (currentIdx + delta + order.length) % order.length;
      state.focusedTicketId = order[nextIdx] ?? null;
      render();
      if (state.focusedTicketId) {
        root
          .querySelector<HTMLElement>(`[data-ticket-id="${state.focusedTicketId}"]`)
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      return;
    }

    if (event.key === 'Enter' && state.focusedTicketId) {
      event.preventDefault();
      selectTicket(state.focusedTicketId);
    }
  });
}
