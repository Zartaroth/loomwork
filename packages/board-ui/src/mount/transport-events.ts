import { normalizeInterfaceLanguage, type InterfaceLanguageSetting } from '../i18n/index.ts';
import type {
  AgentUpdatedEvent,
  BacklogSnapshot,
  BoardHost,
  BoardMode,
  PanelUiState,
  PrUpdatedEvent,
  TicketSelectedEvent,
} from '../protocol/index.ts';
import {
  applyAgentUpdateToSnapshot,
  applyPrUpdateToSnapshot,
  applyUiStatePatch,
  type PanelAppState,
} from '../state/index.ts';
import { isOwnProject } from './project-scope.ts';

export interface TransportEventDeps {
  root: HTMLElement;
  mode: BoardMode;
  state: PanelAppState;
  transport: BoardHost['transport'];
  currentKey: () => string | null;
  adoptSnapshot: (next: BacklogSnapshot, via: 'event' | 'read') => boolean;
  onLanguageChange: (setting: InterfaceLanguageSetting) => void;
  render: () => void;
}

/**
 * Subscribes a mounted board surface to host/worker push events (`backlog.*`, `theme`, `language`).
 */
export function subscribeTransportEvents(deps: TransportEventDeps): () => void {
  const { root, mode, state, transport, currentKey, adoptSnapshot, onLanguageChange, render } =
    deps;

  const unsubs = [
    transport.subscribe<BacklogSnapshot>('backlog.updated', (snapshot) => {
      if (!adoptSnapshot(snapshot, 'event')) {
        return;
      }
      state.loading = false;
      render();
    }),

    transport.subscribe<PrUpdatedEvent>('backlog.prUpdated', (event) => {
      if (!isOwnProject(event.projectKey, currentKey())) {
        return;
      }
      applyPrUpdateToSnapshot(state.snapshot, event);
      render();
    }),

    transport.subscribe<AgentUpdatedEvent>('backlog.agentUpdated', (event) => {
      if (!isOwnProject(event.projectKey, currentKey())) {
        return;
      }
      applyAgentUpdateToSnapshot(state.snapshot, event);
      render();
    }),

    transport.subscribe<PanelUiState>('backlog.uiState', (uiState) => {
      if (!isOwnProject(uiState.projectKey, currentKey())) {
        return;
      }
      applyUiStatePatch(state, uiState);
      render();
    }),

    transport.subscribe<TicketSelectedEvent>('backlog.ticketSelected', (event) => {
      if (!isOwnProject(event.projectKey, currentKey())) {
        return;
      }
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

    transport.subscribe<InterfaceLanguageSetting>('language', (nextLanguage) => {
      onLanguageChange(normalizeInterfaceLanguage(nextLanguage) ?? 'auto');
      render();
    }),
  ];

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}
