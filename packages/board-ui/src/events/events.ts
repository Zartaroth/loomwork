import type { SupportedStatusLanguage, TicketId, TicketStatus } from '@loomwork/core';
import {
  DEFAULT_FILTERS,
  filterTickets,
  isKanbanColumnCollapsed,
  isListGroupCollapsed,
} from '../domain/index.ts';
import type { BoardHostActions, PanelUiState } from '../protocol/index.ts';
import { getPanelStrings, translateBackendError } from '../i18n/index.ts';
import { parsePhaseInput, resolveStateLanguage, type PanelAppState } from '../state/index.ts';
import { bindChangeAndSubmitEvents } from './drawer-events.ts';
import { bindDragAndKeyboardEvents } from './input-events.ts';
import { handleProjectClick } from './project-events.ts';

export interface PanelEventHandlers {
  render: () => void;
  refreshBacklog: () => Promise<void>;
  executeMutation: (
    method: string,
    payload: unknown,
    options?: { closeModal?: boolean; clearCommentDraft?: boolean },
  ) => Promise<boolean>;
  triggerTransition: (ticketId: TicketId, to: TicketStatus) => void;
  selectTicket: (ticketId: TicketId | null) => void;
  syncUiState: (patch: PanelUiState) => Promise<void>;
  setLanguage?: (language: SupportedStatusLanguage) => void;
}

export function bindPanelEvents(
  root: HTMLElement,
  state: PanelAppState,
  actions: BoardHostActions,
  handlers: PanelEventHandlers,
): () => void {
  const { render, refreshBacklog, executeMutation, triggerTransition, selectTicket, syncUiState } =
    handlers;
  let searchSyncTimer: ReturnType<typeof setTimeout> | null = null;

  const onClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (!target) {
      return;
    }

    const externalLink = target.closest<HTMLElement>('[data-external-href]');
    if (externalLink) {
      event.preventDefault();
      const href = externalLink.dataset.externalHref;
      if (href) {
        void actions.openExternal(href);
      }
      return;
    }

    if (handleProjectClick(target, state, actions, render)) {
      return;
    }

    if (target.closest('#btn-refresh') || target.closest('#btn-retry-load')) {
      void refreshBacklog();
      return;
    }

    const langBtn = target.closest<HTMLElement>('[data-set-language]');
    if (langBtn) {
      const nextLang = langBtn.dataset.setLanguage;
      if (nextLang === 'es' || nextLang === 'en') {
        handlers.setLanguage?.(nextLang);
      }
      return;
    }

    if (target.closest('#btn-open-board') && actions.openBoard) {
      const language = resolveStateLanguage(state);
      const fallback = getPanelStrings(language).errors.openBoardFailed;
      void Promise.resolve(actions.openBoard())
        .then((res) => {
          if (res && typeof res === 'object' && 'ok' in res && !res.ok) {
            const errObj = res as { error?: unknown; errorMessage?: unknown };
            const raw =
              (typeof errObj.error === 'string' && errObj.error.trim()) ||
              (typeof errObj.errorMessage === 'string' && errObj.errorMessage.trim()) ||
              '';
            state.errorBanner = raw
              ? translateBackendError(undefined, raw, state.snapshot?.config, language)
              : fallback;
            render();
          }
        })
        .catch((error) => {
          const msg = error instanceof Error ? error.message.trim() : String(error ?? '').trim();
          state.errorBanner = msg || fallback;
          render();
        });
      return;
    }

    if (target.closest('#btn-toggle-filters')) {
      state.compactFiltersOpen = !state.compactFiltersOpen;
      render();
      return;
    }

    const groupToggleBtn = target.closest<HTMLElement>('[data-toggle-list-group]');
    if (groupToggleBtn) {
      const status = groupToggleBtn.dataset.toggleListGroup as TicketStatus | undefined;
      if (status) {
        const currentCollapsed = isListGroupCollapsed(status, state.collapsedListGroups);
        state.collapsedListGroups = {
          ...state.collapsedListGroups,
          [status]: !currentCollapsed,
        };
        void syncUiState({ collapsedListGroups: state.collapsedListGroups });
        render();
      }
      return;
    }

    if (target.closest('#btn-new-ticket') && !state.readOnly) {
      state.modal = { kind: 'create' };
      render();
      return;
    }

    if (target.closest('#btn-proposals')) {
      state.proposalsOpen = !state.proposalsOpen;
      if (state.proposalsOpen && state.selectedTicketId) {
        selectTicket(null);
        return;
      }
      void syncUiState({});
      render();
      return;
    }

    if (target.closest('#btn-close-proposals')) {
      state.proposalsOpen = false;
      void syncUiState({});
      render();
      return;
    }

    if (target.closest('#btn-clear-filters') || target.closest('#btn-reset-empty')) {
      state.filters = { ...DEFAULT_FILTERS };
      void syncUiState({ filters: state.filters });
      render();
      return;
    }

    const colToggleBtn = target.closest<HTMLElement>('[data-toggle-kanban-col]');
    if (colToggleBtn) {
      const status = colToggleBtn.dataset.toggleKanbanCol as TicketStatus | undefined;
      if (status) {
        const filtered = state.snapshot ? filterTickets(state.snapshot.tickets, state.filters) : [];
        const itemsCount = filtered.filter((item) => item.frontmatter.status === status).length;
        const currentCollapsed = isKanbanColumnCollapsed(status, itemsCount, state);
        const nextExpanded = currentCollapsed;
        state.kanbanColumnsExpanded = {
          ...state.kanbanColumnsExpanded,
          [status]: nextExpanded,
        };
        if (status === 'discarded') {
          state.discardedExpanded = nextExpanded;
        }
        void syncUiState({
          kanbanColumnsExpanded: state.kanbanColumnsExpanded,
          ...(status === 'discarded' ? { discardedExpanded: state.discardedExpanded } : {}),
        });
        render();
      }
      return;
    }

    if (target.closest('#btn-toggle-discarded')) {
      state.discardedExpanded = !state.discardedExpanded;
      state.kanbanColumnsExpanded = {
        ...state.kanbanColumnsExpanded,
        discarded: state.discardedExpanded,
      };
      void syncUiState({
        discardedExpanded: state.discardedExpanded,
        kanbanColumnsExpanded: state.kanbanColumnsExpanded,
      });
      render();
      return;
    }

    const dismiss = target.closest<HTMLElement>('[data-dismiss-banner]');
    if (dismiss) {
      if (dismiss.dataset.dismissBanner === 'drag') {
        state.rejectedDrag = null;
        void syncUiState({ rejectedDragNotice: null });
      } else {
        state.errorBanner = null;
      }
      render();
      return;
    }

    const phaseBtn = target.closest<HTMLElement>('[data-phase-select]');
    if (phaseBtn) {
      const val = phaseBtn.dataset.phaseSelect ?? 'all';
      state.filters.phase = val === 'all' ? 'all' : parsePhaseInput(val);
      void syncUiState({ filters: state.filters });
      render();
      return;
    }

    if (target.closest('#btn-close-drawer') || target.closest('#btn-back-to-list')) {
      selectTicket(null);
      return;
    }

    if (target.closest('#btn-edit-ticket') && state.selectedTicketId) {
      state.modal = { kind: 'edit', ticketId: state.selectedTicketId };
      render();
      return;
    }

    if (target.closest('[data-close-modal]') || target.matches('[data-modal-backdrop]')) {
      state.modal = { kind: 'none' };
      render();
      return;
    }

    const openTicketBtn = target.closest<HTMLElement>('[data-open-ticket]');
    if (openTicketBtn) {
      const id = openTicketBtn.dataset.openTicket as TicketId | undefined;
      if (id) {
        selectTicket(id);
      }
      return;
    }

    const openPrBtn = target.closest<HTMLElement>('[data-open-pr]');
    if (openPrBtn) {
      const url = openPrBtn.dataset.openPr;
      if (url) {
        void actions.openExternal(url);
      }
      return;
    }

    const openWtBtn = target.closest<HTMLElement>('[data-open-worktree]');
    if (openWtBtn && actions.openWorktree) {
      const wsId = openWtBtn.dataset.openWorktree;
      if (wsId) {
        void actions.openWorktree(wsId);
      }
      return;
    }

    const focusChatBtn = target.closest<HTMLElement>('[data-focus-chat]');
    if (focusChatBtn && actions.focusWorkerChat) {
      const termId = focusChatBtn.dataset.focusChat;
      if (termId) {
        void actions.focusWorkerChat(termId);
      }
      return;
    }

    const transitionBtn = target.closest<HTMLElement>('[data-transition-to]');
    if (transitionBtn && state.selectedTicketId) {
      const to = transitionBtn.dataset.transitionTo as TicketStatus | undefined;
      if (to) {
        triggerTransition(state.selectedTicketId, to);
      }
      return;
    }

    const approveBtn = target.closest<HTMLElement>('[data-proposal-approve]');
    if (approveBtn) {
      const id = approveBtn.dataset.proposalApprove as TicketId | undefined;
      if (id) {
        void executeMutation('backlog.approve', { id });
      }
      return;
    }

    const rejectBtn = target.closest<HTMLElement>('[data-proposal-reject]');
    if (rejectBtn) {
      const id = rejectBtn.dataset.proposalReject as TicketId | undefined;
      if (id) {
        state.modal = {
          kind: 'transition',
          ticketId: id,
          from: 'proposed',
          to: 'discarded',
          requiresReason: true,
          requiresPr: false,
          defaultPr: null,
          defaultBranch: null,
        };
        render();
      }
      return;
    }

    const convertBtn = target.closest<HTMLElement>('[data-proposal-convert]');
    if (convertBtn) {
      const id = convertBtn.dataset.proposalConvert as TicketId | undefined;
      if (id) {
        state.modal = { kind: 'convert-proposal', ticketId: id };
        render();
      }
      return;
    }

    const cardEl = target.closest<HTMLElement>('[data-ticket-id]');
    if (
      cardEl &&
      (cardEl.classList.contains('kanban-card') || cardEl.classList.contains('list-row'))
    ) {
      const id = cardEl.dataset.ticketId as TicketId | undefined;
      if (id) {
        selectTicket(id);
      }
    }
  };

  const onInput = (event: Event) => {
    const target = event.target as HTMLInputElement | null;
    if (target?.id === 'board-search') {
      state.filters.search = target.value;
      const cursorPos = target.selectionStart ?? target.value.length;
      if (searchSyncTimer) {
        clearTimeout(searchSyncTimer);
      }
      searchSyncTimer = setTimeout(() => {
        searchSyncTimer = null;
        void syncUiState({ filters: state.filters });
      }, 150);
      render();
      const restored = document.getElementById('board-search') as HTMLInputElement | null;
      if (restored) {
        restored.focus();
        restored.setSelectionRange(cursorPos, cursorPos);
      }
    }
  };

  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);

  const cleanupDrawer = bindChangeAndSubmitEvents(root, state, {
    render,
    executeMutation,
    syncUiState,
  });

  const cleanupDragAndKeys = bindDragAndKeyboardEvents(root, state, {
    render,
    triggerTransition,
    selectTicket,
    syncUiState,
  });

  return () => {
    if (searchSyncTimer) {
      clearTimeout(searchSyncTimer);
      searchSyncTimer = null;
    }
    root.removeEventListener('click', onClick);
    root.removeEventListener('input', onInput);
    cleanupDrawer();
    cleanupDragAndKeys();
  };
}
