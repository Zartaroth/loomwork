import type { SupportedStatusLanguage, TicketId } from '@loomwork/core';
import { resolveViewMode } from '../domain/index.ts';
import type {
  BacklogSnapshot,
  BoardHost,
  BoardInstance,
  BoardMutationResponse,
  PanelUiState,
  PluginSurface,
  SelectTicketResponse,
} from '../protocol/index.ts';
import { bindPanelEvents } from '../events/index.ts';
import {
  getPanelStrings,
  normalizeInterfaceLanguage,
  resolveInterfaceLanguage,
  translateBackendError,
  type InterfaceLanguageSetting,
} from '../i18n/index.ts';
import {
  renderBoardHtml,
  renderDetailDrawerHtml,
  renderModalHtml,
  renderProposalsTrayHtml,
} from '../views/index.ts';
import { applyUiStatePatch, createInitialPanelState } from '../state/index.ts';
import { captureFormDraft, getModalIdentityKey, restoreFormDraft } from './draft.ts';
import { createTransitionTrigger } from './transitions.ts';
import { subscribeTransportEvents } from './transport-events.ts';
import { measureWidth, observeViewportWidth } from './viewport.ts';
import { projectIdentity, resetStateForProject, scopePayload } from './project-scope.ts';
import { syncPhaseTabsScroll, updatePhaseTabsFade } from './phase-scroll.ts';

export function mountBoard(root: HTMLElement, host: BoardHost): BoardInstance {
  const { mode, actions } = host;
  const protocolSurface: PluginSurface = mode === 'editor' ? 'editor' : 'panel';
  let disposed = false;
  let readyNotified = false;
  /** A bound surface (the large view) keeps the project of its own board file for its whole life. */
  const isBound = typeof host.resolveProjectKey === 'function';
  let boundKey: string | null = null;
  let lastScrolledPhase: string | null = null;
  let hostLanguageSetting: InterfaceLanguageSetting =
    normalizeInterfaceLanguage(host.language) ?? 'auto';
  let renderedModalKey = 'none';
  let renderedSelectedTicketId: TicketId | null = null;

  const state = createInitialPanelState({
    mode,
    capabilities: {
      openWorktree: Boolean(actions.openWorktree),
      focusWorkerChat: Boolean(actions.focusWorkerChat),
      openBoard: mode === 'sidebar' && Boolean(actions.openBoard),
      openProjectBoard: Boolean(actions.openProjectBoard),
      setLanguage: Boolean(actions.setLanguage),
    },
    viewportWidth: measureWidth(root),
    readOnly: host.readOnly === true,
  });

  function syncUiLanguage(): SupportedStatusLanguage {
    const resolved = resolveInterfaceLanguage({
      setting: hostLanguageSetting,
      hostLocale: host.locale,
      projectLanguage: state.snapshot?.language ?? state.snapshot?.config?.project.language,
    });
    state.uiLanguage = resolved;
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = resolved;
    }
    return resolved;
  }

  function currentKey(): string | null {
    return isBound ? boundKey : (state.snapshot?.projectKey ?? null);
  }

  const transport: BoardHost['transport'] = {
    subscribe: host.transport.subscribe,
    request: <T = unknown>(method: string, payload?: unknown) => {
      const isRead = method === 'backlog.snapshot' || method === 'backlog.refresh';
      const scoped = isRead && !isBound ? payload : scopePayload(method, payload, currentKey());
      return host.transport.request<T>(method, scoped);
    },
  };

  /**
   * Takes a snapshot only when it is about the project this surface shows: a large view accepts
   * its own key and nothing else; a sidebar follows the snapshots the host marks as active.
   * Moving to another project drops what belonged to the previous one.
   */
  function adoptSnapshot(next: BacklogSnapshot, via: 'event' | 'read'): boolean {
    const previous = state.snapshot;
    if (isBound) {
      if (next.projectKey !== boundKey) {
        return false;
      }
    } else if (projectIdentity(previous) !== projectIdentity(next) && next.active === false) {
      // Not the project the host looks at: a late reply or a background update never moves a
      // sidebar that already shows a project (one with nothing yet still takes a reply)
      if (via === 'event' || previous !== null) {
        return false;
      }
    }
    state.snapshot = next;
    syncUiLanguage();
    if (previous && projectIdentity(previous) !== projectIdentity(next)) {
      resetStateForProject(state);
      void reloadUiState();
    }
    return true;
  }

  async function reloadUiState(): Promise<void> {
    if (!state.snapshot?.projectKey) {
      return;
    }
    const identity = projectIdentity(state.snapshot);
    try {
      const uiState = await transport.request<PanelUiState>('backlog.getUiState');
      if (!disposed && projectIdentity(state.snapshot) === identity) {
        applyUiStatePatch(state, uiState);
        render();
      }
    } catch {
      // A missing saved state leaves the defaults
    }
  }

  async function resolveBoundKey(): Promise<boolean> {
    if (!host.resolveProjectKey) {
      return true;
    }
    boundKey = await host.resolveProjectKey().catch(() => null);
    state.fatalMessage = boundKey
      ? null
      : getPanelStrings(syncUiLanguage()).errors.boardWithoutProject;
    return boundKey !== null;
  }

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
    syncUiLanguage();
    applySurfaceClasses();
    const capturedDraft = captureFormDraft(root, state, renderedModalKey, renderedSelectedTicketId);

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

    renderedModalKey = getModalIdentityKey(state.modal);
    renderedSelectedTicketId = state.selectedTicketId;
    restoreFormDraft(root, state, capturedDraft);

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
      const [, resolvedLang] = await Promise.all([
        resolveBoundKey(),
        host.resolveLanguage ? host.resolveLanguage().catch(() => null) : Promise.resolve(null),
      ]);
      const normalized = normalizeInterfaceLanguage(resolvedLang);
      if (normalized) {
        hostLanguageSetting = normalized;
        syncUiLanguage();
      }
      if (isBound && boundKey === null) {
        return;
      }
      const snapshot = await transport.request<BacklogSnapshot>('backlog.snapshot');
      if (disposed) {
        return;
      }
      adoptSnapshot(snapshot, 'read');
      if (snapshot.projectKey) {
        const uiState = await transport
          .request<PanelUiState>('backlog.getUiState')
          .catch(() => ({}));
        if (!disposed) {
          applyUiStatePatch(state, uiState);
        }
      }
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
      if (isBound && boundKey === null && !(await resolveBoundKey())) {
        return;
      }
      adoptSnapshot(await transport.request<BacklogSnapshot>('backlog.refresh'), 'read');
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
    mutOptions: { closeModal?: boolean; clearCommentDraft?: boolean } = {},
  ): Promise<boolean> {
    if (state.readOnly) {
      return false;
    }
    state.busy = true;
    state.errorBanner = null;
    const startedIn = projectIdentity(state.snapshot);
    try {
      const res = await transport.request<BoardMutationResponse>(method, payload);
      if (projectIdentity(state.snapshot) !== startedIn) {
        return res.ok;
      }
      if (!res.ok) {
        state.errorBanner = translateBackendError(
          res.errorCode,
          res.errorMessage,
          state.snapshot?.config,
          syncUiLanguage(),
        );
        render();
        return false;
      }
      if (res.snapshot && projectIdentity(res.snapshot) === startedIn) {
        state.snapshot = res.snapshot;
      }
      if (mutOptions.closeModal) {
        state.modal = { kind: 'none' };
      }
      if (mutOptions.clearCommentDraft) {
        const commentInput = root.querySelector<HTMLInputElement>('#comment-input');
        if (commentInput) {
          commentInput.value = '';
        }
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

  const triggerTransition = createTransitionTrigger(state, render, executeMutation);
  const cleanupEvents = bindPanelEvents(root, state, actions, {
    render,
    refreshBacklog,
    executeMutation,
    triggerTransition,
    selectTicket,
    syncUiState,
    setLanguage: (language) => {
      hostLanguageSetting = language;
      void actions.setLanguage?.(language);
      render();
    },
  });
  const cleanupTransport = subscribeTransportEvents({
    root,
    mode,
    state,
    transport,
    currentKey,
    adoptSnapshot,
    onLanguageChange: (setting) => {
      hostLanguageSetting = setting;
    },
    render,
  });
  const cleanupViewport = observeViewportWidth(root, state, mode, render, () => {
    applySurfaceClasses();
    const tabsEl = root.querySelector<HTMLElement>('.phase-tabs');
    if (tabsEl) {
      updatePhaseTabsFade(tabsEl);
    }
  });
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
