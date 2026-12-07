import type {
  TicketArea,
  TicketId,
  TicketPriority,
  TicketRole,
  TicketStatus,
  TicketType,
} from '../../vendor/backlog-core.d.mts';
import {
  DEFAULT_FILTERS,
  isListGroupCollapsed,
  toggleMarkdownChecklistItem,
} from '../domain/board-logic.ts';
import type { OpenBoardResponse, PanelUiState } from '../protocol.ts';
import type { OrcaFrameApi } from '../types/orca-api.ts';
import { parseConvertProposalPayload, parsePhaseInput, parseTicketFormPayload } from './actions.ts';
import { bindDragAndKeyboardEvents } from './input-events.ts';
import { findTicketCard, type PanelAppState } from './state.ts';

export interface PanelEventHandlers {
  render: () => void;
  refreshBacklog: () => Promise<void>;
  executeMutation: (
    method: string,
    payload: unknown,
    options?: { closeModal?: boolean },
  ) => Promise<boolean>;
  triggerTransition: (ticketId: TicketId, to: TicketStatus) => void;
  selectTicket: (ticketId: TicketId | null) => void;
  syncUiState: (patch: PanelUiState) => Promise<void>;
}

export function bindPanelEvents(
  root: HTMLElement,
  state: PanelAppState,
  orcaApi: OrcaFrameApi,
  handlers: PanelEventHandlers,
): void {
  const { render, refreshBacklog, executeMutation, triggerTransition, selectTicket, syncUiState } =
    handlers;
  let searchSyncTimer: ReturnType<typeof setTimeout> | null = null;

  root.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) {
      return;
    }

    const externalLink = target.closest<HTMLElement>('[data-external-href]');
    if (externalLink) {
      event.preventDefault();
      const href = externalLink.dataset.externalHref;
      if (href && orcaApi.shell) {
        void orcaApi.shell.openExternal(href);
      }
      return;
    }

    if (target.closest('#btn-refresh') || target.closest('#btn-retry-load')) {
      void refreshBacklog();
      return;
    }

    if (target.closest('#btn-open-board')) {
      void orcaApi.plugin
        .request<OpenBoardResponse>('backlog.openBoard')
        .then((res) => {
          if (!res.ok) {
            state.errorBanner = res.error ?? 'No se pudo abrir el tablero en una pestaña.';
            render();
          }
        })
        .catch((error) => {
          state.errorBanner = error instanceof Error ? error.message : String(error);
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

    if (target.closest('#btn-new-ticket')) {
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

    if (target.closest('#btn-toggle-discarded')) {
      state.discardedExpanded = !state.discardedExpanded;
      void syncUiState({});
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
      if (url && orcaApi.shell) {
        void orcaApi.shell.openExternal(url);
      }
      return;
    }

    const openWtBtn = target.closest<HTMLElement>('[data-open-worktree]');
    if (openWtBtn) {
      const wsId = openWtBtn.dataset.openWorktree;
      if (wsId) {
        void orcaApi.plugin.request('backlog.openWorktree', { workspaceId: wsId });
      }
      return;
    }

    const focusChatBtn = target.closest<HTMLElement>('[data-focus-chat]');
    if (focusChatBtn) {
      const termId = focusChatBtn.dataset.focusChat;
      if (termId) {
        void orcaApi.plugin.request('backlog.focusWorkerChat', { terminalId: termId });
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
  });

  root.addEventListener('input', (event) => {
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
  });

  root.addEventListener('change', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) {
      return;
    }
    if (target instanceof HTMLSelectElement) {
      if (target.id === 'filter-role') {
        state.filters.role = target.value as 'all' | TicketRole;
      } else if (target.id === 'filter-area') {
        state.filters.area = target.value as 'all' | TicketArea;
      } else if (target.id === 'filter-type') {
        state.filters.type = target.value as 'all' | TicketType;
      } else if (target.id === 'filter-priority') {
        state.filters.priority = target.value as 'all' | TicketPriority;
      }
      void syncUiState({ filters: state.filters });
      render();
      return;
    }

    if (
      target instanceof HTMLInputElement &&
      target.type === 'checkbox' &&
      target.dataset.checklistIndex !== undefined &&
      target.closest('[data-spec-markdown]') &&
      state.selectedTicketId
    ) {
      const card = findTicketCard(state, state.selectedTicketId);
      const idx = Number(target.dataset.checklistIndex);
      if (card && Number.isInteger(idx)) {
        const currentSpec = card.sections?.spec ?? card.body;
        const nextSpec = toggleMarkdownChecklistItem(currentSpec, idx);
        void executeMutation('backlog.edit', { id: card.frontmatter.id, spec: nextSpec });
      }
    }
  });

  root.addEventListener('submit', (event) => {
    const form = event.target as HTMLFormElement | null;
    if (!form) {
      return;
    }
    event.preventDefault();

    if (form.id === 'comment-form' && state.selectedTicketId) {
      const input = form.querySelector<HTMLInputElement>('#comment-input');
      const text = input?.value.trim() ?? '';
      if (text.length > 0) {
        void executeMutation('backlog.comment', { id: state.selectedTicketId, text });
      }
      return;
    }

    if (form.id === 'modal-transition-form' && state.modal.kind === 'transition') {
      const data = new FormData(form);
      const reason = String(data.get('reason') ?? '').trim();
      const prRaw = String(data.get('pr') ?? '').trim();
      const branchRaw = String(data.get('branch') ?? '').trim();
      const prNum = prRaw ? Number(prRaw) : undefined;
      void executeMutation(
        'backlog.move',
        {
          id: state.modal.ticketId,
          to: state.modal.to,
          reason: reason || undefined,
          pr: prNum,
          branch: branchRaw || undefined,
        },
        { closeModal: true },
      );
      return;
    }

    if (form.id === 'modal-ticket-form') {
      const payload = parseTicketFormPayload(form, state.snapshot?.config ?? null);
      const method = form.dataset.mode === 'edit' ? 'backlog.edit' : 'backlog.create';
      void executeMutation(method, payload, { closeModal: true });
      return;
    }

    if (form.id === 'modal-convert-form') {
      const payload = parseConvertProposalPayload(form, state.snapshot?.config ?? null);
      void executeMutation('backlog.convertProposal', payload, { closeModal: true });
    }
  });

  bindDragAndKeyboardEvents(root, state, {
    render,
    triggerTransition,
    selectTicket,
    syncUiState,
  });
}
