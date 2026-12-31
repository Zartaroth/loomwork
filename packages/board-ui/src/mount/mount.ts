import type { TicketId, TicketStatus } from '@loomwork/core';
import { resolveViewMode } from '../domain/index.ts';
import type {
  AgentUpdatedEvent,
  BacklogSnapshot,
  BoardHost,
  BoardInstance,
  BoardMutationResponse,
  PanelUiState,
  PluginSurface,
  PrUpdatedEvent,
  SelectTicketResponse,
  TicketSelectedEvent,
} from '../protocol/index.ts';
import { bindPanelEvents } from '../events/index.ts';
import { getPanelStrings } from '../i18n/index.ts';
import {
  getColumnDropEvaluation,
  renderBoardHtml,
  renderDetailDrawerHtml,
  renderModalHtml,
  renderProposalsTrayHtml,
} from '../views/index.ts';
import {
  applyAgentUpdateToSnapshot,
  applyPrUpdateToSnapshot,
  applyUiStatePatch,
  createInitialPanelState,
  findTicketCard,
} from '../state/index.ts';
import { syncPhaseTabsScroll, updatePhaseTabsFade } from './phase-scroll.ts';

function measureWidth(root: HTMLElement): number {
  const rectWidth = root.getBoundingClientRect().width;
  if (rectWidth > 0) {
    return Math.round(rectWidth);
  }
  if (typeof window !== 'undefined' && window.innerWidth > 0) {
    return window.innerWidth;
  }
  return 1024;
}

export function mountBoard(root: HTMLElement, host: BoardHost): BoardInstance {
  const { mode, transport, actions } = host;
  const protocolSurface: PluginSurface = mode === 'editor' ? 'editor' : 'panel';
  let disposed = false;
  let readyNotified = false;
  let lastScrolledPhase: string | null = null;

  const state = createInitialPanelState({
    mode,
    capabilities: {
      openWorktree: Boolean(actions.openWorktree),
      focusWorkerChat: Boolean(actions.focusWorkerChat),
      openBoard: mode === 'sidebar' && Boolean(actions.openBoard),
    },
    viewportWidth: measureWidth(root),
    readOnly: host.readOnly === true,
  });

  function applySurfaceClasses(): void {
    const viewMode = resolveViewMode(state.surface, state.viewportWidth);
    root.classList.toggle('read-only', state.readOnly);
    root.classList.toggle('surface-editor', state.surface === 'editor');
    root.classList.toggle('surface-panel', state.surface !== 'editor');
    root.classList.toggle('view-kanban', viewMode === 'kanban');
    root.classList.toggle('view-list', viewMode === 'list');
    root.classList.toggle(
      'view-narrow',
      viewMode === 'list' && state.viewportWidth > 0 && state.viewportWidth < 420,
    );
  }

  function render(): void {
    if (disposed) {
      return;
    }
    applySurfaceClasses();

    const scrollPositions = new Map<string, number>();
    for (const col of root.querySelectorAll<HTMLElement>('.col-cards')) {
      const status = col.closest<HTMLElement>('[data-status-col]')?.dataset.statusCol;
      if (status) {
        scrollPositions.set(status, col.scrollTop);
      }
    }
    const boardEl = root.querySelector<HTMLElement>('.kanban-board');
    const boardScrollLeft = boardEl?.scrollLeft ?? 0;
    const listEl = root.querySelector<HTMLElement>('.compact-list');
    const listScrollTop = listEl?.scrollTop ?? 0;
    const phaseTabsEl = root.querySelector<HTMLElement>('.phase-tabs');
    const phaseTabsScrollLeft = phaseTabsEl?.scrollLeft ?? 0;

    root.innerHTML = [
      renderBoardHtml(state),
      renderDetailDrawerHtml(state),
      renderProposalsTrayHtml(state),
      renderModalHtml(state),
    ].join('');

    const nextBoardEl = root.querySelector<HTMLElement>('.kanban-board');
    if (nextBoardEl) {
      nextBoardEl.scrollLeft = boardScrollLeft;
    }
    const nextListEl = root.querySelector<HTMLElement>('.compact-list');
    if (nextListEl) {
      nextListEl.scrollTop = listScrollTop;
    }
    for (const col of root.querySelectorAll<HTMLElement>('.col-cards')) {
      const status = col.closest<HTMLElement>('[data-status-col]')?.dataset.statusCol;
      if (status && scrollPositions.has(status)) {
        col.scrollTop = scrollPositions.get(status) ?? 0;
      }
    }

    const phaseKey = state.snapshot?.status === 'ready' ? String(state.filters.phase) : null;
    const shouldScrollActivePhase = phaseKey !== null && phaseKey !== lastScrolledPhase;
    if (phaseKey !== null) {
      lastScrolledPhase = phaseKey;
    }
    syncPhaseTabsScroll(root, phaseTabsScrollLeft, shouldScrollActivePhase);
  }

  async function syncUiState(patch: PanelUiState): Promise<void> {
    try {
      const payload: PanelUiState = {
        discardedExpanded: state.discardedExpanded,
        kanbanColumnsExpanded: state.kanbanColumnsExpanded,
        collapsedListGroups: state.collapsedListGroups,
        filters: state.filters,
        rejectedDragNotice: state.rejectedDrag,
        ...patch,
      };
      await transport.request('backlog.setUiState', payload);
    } catch {
      // Do not block the UI if secondary persistence fails
    }
  }

  function notifyHostReady(): void {
    if (readyNotified) {
      return;
    }
    readyNotified = true;
    host.onReady?.();
  }

  async function loadInitial(): Promise<void> {
    state.loading = true;
    render();
    try {
      const [snapshot, uiState] = await Promise.all([
        transport.request<BacklogSnapshot>('backlog.snapshot'),
        transport.request<PanelUiState>('backlog.getUiState').catch(() => ({})),
      ]);
      if (disposed) {
        return;
      }
      state.snapshot = snapshot;
      applyUiStatePatch(state, uiState);
    } catch (error) {
      if (!disposed) {
        state.errorBanner = error instanceof Error ? error.message : String(error);
      }
    } finally {
      if (!disposed) {
        state.loading = false;
        render();
        notifyHostReady();
      }
    }
  }

  async function refreshBacklog(): Promise<void> {
    state.busy = true;
    try {
      state.snapshot = await transport.request<BacklogSnapshot>('backlog.refresh');
      state.errorBanner = null;
    } catch (error) {
      state.errorBanner = error instanceof Error ? error.message : String(error);
    } finally {
      state.busy = false;
      render();
    }
  }

  async function executeMutation(
    method: string,
    payload: unknown,
    mutOptions: { closeModal?: boolean } = {},
  ): Promise<boolean> {
    if (state.readOnly) {
      return false;
    }
    state.busy = true;
    state.errorBanner = null;
    try {
      const res = await transport.request<BoardMutationResponse>(method, payload);
      if (!res.ok) {
        state.errorBanner =
          res.errorMessage ?? getPanelStrings(state.snapshot?.language).errors.operationFailed;
        render();
        return false;
      }
      if (res.snapshot) {
        state.snapshot = res.snapshot;
      }
      if (mutOptions.closeModal) {
        state.modal = { kind: 'none' };
      }
      state.rejectedDrag = null;
      render();
      return true;
    } catch (error) {
      state.errorBanner = error instanceof Error ? error.message : String(error);
      render();
      return false;
    } finally {
      state.busy = false;
    }
  }

  function triggerTransition(ticketId: TicketId, to: TicketStatus): void {
    const card = findTicketCard(state, ticketId);
    if (!card) {
      return;
    }
    const evalRes = getColumnDropEvaluation(card, to, state.snapshot?.language);
    if (!evalRes.allowed) {
      state.rejectedDrag = {
        ticketId,
        from: card.frontmatter.status,
        to,
        reason: evalRes.reason,
      };
      render();
      return;
    }

    if (evalRes.spec?.requiresReason || evalRes.spec?.requiresPr) {
      state.modal = {
        kind: 'transition',
        ticketId,
        from: card.frontmatter.status,
        to,
        requiresReason: evalRes.spec.requiresReason,
        requiresPr: evalRes.spec.requiresPr,
        defaultPr: card.frontmatter.pr,
        defaultBranch: card.frontmatter.branch,
      };
      render();
      return;
    }

    void executeMutation('backlog.move', { id: ticketId, to });
  }

  function selectTicket(ticketId: TicketId | null): void {
    state.selectedTicketId = ticketId;
    if (ticketId) {
      state.focusedTicketId = ticketId;
      state.proposalsOpen = false;
    } else if (mode === 'editor') {
      state.editorFallbackDrawerOpen = false;
    }
    render();
    void transport
      .request<SelectTicketResponse>('backlog.selectTicket', {
        ticketId,
        fromSurface: protocolSurface,
      })
      .then((res) => {
        if (mode === 'editor' && ticketId !== null && state.selectedTicketId === ticketId) {
          const shouldShowFallback = !res.panelVisible;
          if (state.editorFallbackDrawerOpen !== shouldShowFallback) {
            state.editorFallbackDrawerOpen = shouldShowFallback;
            render();
          }
        }
      })
      .catch(() => {
        if (mode === 'editor' && ticketId !== null && state.selectedTicketId === ticketId) {
          state.editorFallbackDrawerOpen = true;
          render();
        }
      });
  }

  function subscribeTransportEvents(): () => void {
    const unsubs = [
      transport.subscribe<BacklogSnapshot>('backlog.updated', (snapshot) => {
        state.snapshot = snapshot;
        state.loading = false;
        render();
      }),

      transport.subscribe<PrUpdatedEvent>('backlog.prUpdated', (event) => {
        applyPrUpdateToSnapshot(state.snapshot, event);
        render();
      }),

      transport.subscribe<AgentUpdatedEvent>('backlog.agentUpdated', (event) => {
        applyAgentUpdateToSnapshot(state.snapshot, event);
        render();
      }),

      transport.subscribe<PanelUiState>('backlog.uiState', (uiState) => {
        applyUiStatePatch(state, uiState);
        render();
      }),

      transport.subscribe<TicketSelectedEvent>('backlog.ticketSelected', (event) => {
        if (mode === 'sidebar' && event.probeId) {
          const isVisible =
            typeof document !== 'undefined' &&
            document.visibilityState === 'visible' &&
            root.getBoundingClientRect().width > 0;
          if (isVisible) {
            void transport
              .request('backlog.panelAck', { probeId: event.probeId, visible: true })
              .catch(() => undefined);
          }
        }
        if (
          state.selectedTicketId === event.ticketId &&
          !(mode === 'editor' && event.ticketId === null && state.editorFallbackDrawerOpen)
        ) {
          return;
        }
        state.selectedTicketId = event.ticketId;
        if (event.ticketId) {
          state.focusedTicketId = event.ticketId;
          state.proposalsOpen = false;
        } else if (mode === 'editor') {
          state.editorFallbackDrawerOpen = false;
        }
        render();
        if (mode === 'editor' && event.ticketId) {
          root
            .querySelector<HTMLElement>(`[data-ticket-id="${event.ticketId}"]`)
            ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }),

      transport.subscribe('theme', () => {
        render();
      }),
    ];

    return () => {
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }

  function observeViewportWidth(): () => void {
    if (mode === 'editor') {
      return () => {};
    }
    const handleResize = () => {
      const nextWidth = measureWidth(root);
      const prevMode = resolveViewMode(state.surface, state.viewportWidth);
      const nextMode = resolveViewMode(state.surface, nextWidth);
      state.viewportWidth = nextWidth;
      if (prevMode !== nextMode) {
        render();
      } else {
        applySurfaceClasses();
        const tabsEl = root.querySelector<HTMLElement>('.phase-tabs');
        if (tabsEl) {
          updatePhaseTabsFade(tabsEl);
        }
      }
    };

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
    observer?.observe(root);
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', handleResize);
    }

    return () => {
      observer?.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', handleResize);
      }
    };
  }

  const cleanupEvents = bindPanelEvents(root, state, actions, {
    render,
    refreshBacklog,
    executeMutation,
    triggerTransition,
    selectTicket,
    syncUiState,
  });
  const cleanupTransport = subscribeTransportEvents();
  const cleanupViewport = observeViewportWidth();
  void loadInitial();

  return {
    unmount: () => {
      disposed = true;
      cleanupEvents();
      cleanupTransport();
      cleanupViewport();
    },
  };
}
