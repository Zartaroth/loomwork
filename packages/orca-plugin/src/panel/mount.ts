import type { TicketId, TicketStatus } from '../../vendor/backlog-core.d.mts';
import { resolveViewMode } from '../domain/board-logic.ts';
import type {
  AgentUpdatedEvent,
  BacklogSnapshot,
  PanelUiState,
  PluginSurface,
  PrUpdatedEvent,
  SelectTicketResponse,
  TicketSelectedEvent,
} from '../protocol.ts';
import type { OrcaFrameApi } from '../types/orca-api.ts';
import type { WorkerMutationResponse } from '../worker.ts';
import { renderBoardHtml } from './board-view.ts';
import { getColumnDropEvaluation } from './card-view.ts';
import { renderDetailDrawerHtml } from './detail-drawer.ts';
import { bindPanelEvents } from './events.ts';
import { renderModalHtml } from './modals.ts';
import { renderProposalsTrayHtml } from './proposals-tray.ts';
import {
  applyAgentUpdateToSnapshot,
  applyPrUpdateToSnapshot,
  applyUiStatePatch,
  createInitialPanelState,
  findTicketCard,
} from './state.ts';

function getRoot(): HTMLElement {
  const el = document.getElementById('app');
  if (!el) {
    throw new Error('Falta el contenedor #app del panel.');
  }
  return el;
}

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

export function mountBacklogUi(options: {
  surface: PluginSurface;
  orca: OrcaFrameApi;
}): void {
  const { surface, orca } = options;
  const root = getRoot();
  const state = createInitialPanelState({
    surface,
    viewportWidth: measureWidth(root),
  });

  function applySurfaceClasses(): void {
    const viewMode = resolveViewMode(state.surface, state.viewportWidth);
    root.classList.toggle('surface-editor', state.surface === 'editor');
    root.classList.toggle('surface-panel', state.surface === 'panel');
    root.classList.toggle('view-kanban', viewMode === 'kanban');
    root.classList.toggle('view-list', viewMode === 'list');
  }

  function render(): void {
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
  }

  async function syncUiState(patch: PanelUiState): Promise<void> {
    try {
      const payload: PanelUiState = {
        discardedExpanded: state.discardedExpanded,
        collapsedListGroups: state.collapsedListGroups,
        rejectedDragNotice: state.rejectedDrag,
        ...(surface === 'panel'
          ? {
              selectedTicketId: state.selectedTicketId,
              proposalsOpen: state.proposalsOpen,
            }
          : {}),
        ...patch,
      };
      await orca.plugin.request('backlog.setUiState', payload);
    } catch {
      // No bloquear la UI si falla persistencia secundaria
    }
  }

  let documentInitialized = false;
  function ensureEditorDocumentSubscribed(): void {
    if (documentInitialized || surface !== 'editor' || !orca.document) {
      return;
    }
    documentInitialized = true;
    // Indicar a Orca que el editor personalizado está listo tras cargar el primer snapshot
    void orca.document.get().catch(() => undefined);
    orca.document.onDidChange(() => {});
  }

  async function loadInitial(): Promise<void> {
    state.loading = true;
    render();
    try {
      const [snapshot, uiState] = await Promise.all([
        orca.plugin.request<BacklogSnapshot>('backlog.snapshot'),
        orca.plugin.request<PanelUiState>('backlog.getUiState').catch(() => ({})),
      ]);
      state.snapshot = snapshot;
      applyUiStatePatch(state, uiState, {
        includeSurfaceLocal: true,
      });
    } catch (error) {
      state.errorBanner = error instanceof Error ? error.message : String(error);
    } finally {
      state.loading = false;
      render();
      ensureEditorDocumentSubscribed();
    }
  }

  async function refreshBacklog(): Promise<void> {
    state.busy = true;
    try {
      state.snapshot = await orca.plugin.request<BacklogSnapshot>('backlog.refresh');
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
    state.busy = true;
    state.errorBanner = null;
    try {
      const res = await orca.plugin.request<WorkerMutationResponse>(method, payload);
      if (!res.ok) {
        state.errorBanner = res.errorMessage ?? 'No se pudo completar la operación.';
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
    const evalRes = getColumnDropEvaluation(card, to);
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
    } else if (surface === 'editor') {
      state.editorFallbackDrawerOpen = false;
    }
    render();
    void orca.plugin
      .request<SelectTicketResponse>('backlog.selectTicket', {
        ticketId,
        fromSurface: surface,
      })
      .then((res) => {
        if (surface === 'editor' && ticketId !== null && state.selectedTicketId === ticketId) {
          const shouldShowFallback = !res.panelVisible;
          if (state.editorFallbackDrawerOpen !== shouldShowFallback) {
            state.editorFallbackDrawerOpen = shouldShowFallback;
            render();
          }
        }
      })
      .catch(() => {
        if (surface === 'editor' && ticketId !== null && state.selectedTicketId === ticketId) {
          state.editorFallbackDrawerOpen = true;
          render();
        }
      });
  }

  function subscribeWorkerPosts(): void {
    orca.plugin.on<BacklogSnapshot>('backlog.updated', (snapshot) => {
      state.snapshot = snapshot;
      state.loading = false;
      render();
    });

    orca.plugin.on<PrUpdatedEvent>('backlog.prUpdated', (event) => {
      applyPrUpdateToSnapshot(state.snapshot, event);
      render();
    });

    orca.plugin.on<AgentUpdatedEvent>('backlog.agentUpdated', (event) => {
      applyAgentUpdateToSnapshot(state.snapshot, event);
      render();
    });

    orca.plugin.on<PanelUiState>('backlog.uiState', (uiState) => {
      applyUiStatePatch(state, uiState, { includeSurfaceLocal: false });
      render();
    });

    orca.plugin.on<TicketSelectedEvent>('backlog.ticketSelected', (event) => {
      if (surface === 'panel' && event.probeId) {
        const isVisible =
          typeof document !== 'undefined' &&
          document.visibilityState === 'visible' &&
          root.getBoundingClientRect().width > 0;
        if (isVisible) {
          void orca.plugin
            .request('backlog.panelAck', { probeId: event.probeId, visible: true })
            .catch(() => undefined);
        }
      }
      if (
        state.selectedTicketId === event.ticketId &&
        !(surface === 'editor' && event.ticketId === null && state.editorFallbackDrawerOpen)
      ) {
        return;
      }
      state.selectedTicketId = event.ticketId;
      if (event.ticketId) {
        state.focusedTicketId = event.ticketId;
        state.proposalsOpen = false;
      } else if (surface === 'editor') {
        state.editorFallbackDrawerOpen = false;
      }
      render();
      if (surface === 'editor' && event.ticketId) {
        root
          .querySelector<HTMLElement>(`[data-ticket-id="${event.ticketId}"]`)
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });

    orca.on('theme', () => {
      render();
    });
  }

  function observeViewportWidth(): void {
    if (surface === 'editor') {
      return;
    }
    const handleResize = () => {
      const nextWidth = measureWidth(root);
      const prevMode = resolveViewMode(state.surface, state.viewportWidth);
      const nextMode = resolveViewMode(state.surface, nextWidth);
      state.viewportWidth = nextWidth;
      if (prevMode !== nextMode) {
        render();
      }
    };

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(handleResize);
      observer.observe(root);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', handleResize);
    }
  }

  bindPanelEvents(root, state, orca, {
    render,
    refreshBacklog,
    executeMutation,
    triggerTransition,
    selectTicket,
    syncUiState,
  });
  subscribeWorkerPosts();
  observeViewportWidth();
  void loadInitial();
}
