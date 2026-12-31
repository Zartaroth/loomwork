import type { TicketId, TicketStatus } from '@loomwork/core';
import {
  filterTickets,
  groupTicketsByStatus,
  KANBAN_STATUS_ORDER,
  resolveViewMode,
} from '../domain/index.ts';
import type { PanelUiState } from '../protocol/index.ts';
import {
  applyDragStylesOnDom,
  clearDragStylesOnDom,
  getVisibleTicketOrder,
  type PanelAppState,
} from '../state/index.ts';

export function bindDragAndKeyboardEvents(
  root: HTMLElement,
  state: PanelAppState,
  handlers: {
    render: () => void;
    triggerTransition: (ticketId: TicketId, to: TicketStatus) => void;
    selectTicket: (ticketId: TicketId | null) => void;
    syncUiState: (patch: PanelUiState) => Promise<void>;
  },
): () => void {
  const { render, triggerTransition, selectTicket, syncUiState } = handlers;

  const onDragStart = (event: DragEvent) => {
    const cardEl = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      '.kanban-card[data-ticket-id]',
    );
    if (!cardEl || state.readOnly) {
      event.preventDefault();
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
  };

  const onDragOver = (event: DragEvent) => {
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
  };

  const onDrop = (event: DragEvent) => {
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
  };

  const onDragEnd = () => {
    state.draggingTicketId = null;
    state.dragOverColumn = null;
    clearDragStylesOnDom(root);
  };

  const onKeyDown = (event: KeyboardEvent) => {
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
      if (state.snapshot?.status === 'ready' && !state.readOnly) {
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
        kanbanColumnsExpanded: state.kanbanColumnsExpanded,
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
  };

  root.addEventListener('dragstart', onDragStart);
  root.addEventListener('dragover', onDragOver);
  root.addEventListener('drop', onDrop);
  root.addEventListener('dragend', onDragEnd);
  document.addEventListener('keydown', onKeyDown);

  return () => {
    root.removeEventListener('dragstart', onDragStart);
    root.removeEventListener('dragover', onDragOver);
    root.removeEventListener('drop', onDrop);
    root.removeEventListener('dragend', onDragEnd);
    document.removeEventListener('keydown', onKeyDown);
  };
}
