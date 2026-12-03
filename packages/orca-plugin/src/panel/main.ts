import type { TicketId, TicketStatus } from '../../vendor/backlog-core.d.mts';
import type {
  AgentUpdatedEvent,
  BacklogSnapshot,
  PanelUiState,
  PrUpdatedEvent,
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

declare const orca: OrcaFrameApi;

const state = createInitialPanelState();

function getRoot(): HTMLElement {
  const el = document.getElementById('app');
  if (!el) {
    throw new Error('Falta el contenedor #app del panel.');
  }
  return el;
}

function render(): void {
  const root = getRoot();
  const scrollPositions = new Map<string, number>();
  for (const col of root.querySelectorAll<HTMLElement>('.col-cards')) {
    const status = col.closest<HTMLElement>('[data-status-col]')?.dataset.statusCol;
    if (status) {
      scrollPositions.set(status, col.scrollTop);
    }
  }
  const boardEl = root.querySelector<HTMLElement>('.kanban-board');
  const boardScrollLeft = boardEl?.scrollLeft ?? 0;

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
  for (const col of root.querySelectorAll<HTMLElement>('.col-cards')) {
    const status = col.closest<HTMLElement>('[data-status-col]')?.dataset.statusCol;
    if (status && scrollPositions.has(status)) {
      col.scrollTop = scrollPositions.get(status) ?? 0;
    }
  }
}

async function syncUiState(patch: PanelUiState): Promise<void> {
  try {
    await orca.plugin.request('backlog.setUiState', {
      selectedTicketId: state.selectedTicketId,
      proposalsOpen: state.proposalsOpen,
      discardedExpanded: state.discardedExpanded,
      rejectedDragNotice: state.rejectedDrag,
      ...patch,
    });
  } catch {
    // No bloquear la UI si falla persistencia secundaria
  }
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
    applyUiStatePatch(state, uiState);
  } catch (error) {
    state.errorBanner = error instanceof Error ? error.message : String(error);
  } finally {
    state.loading = false;
    render();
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
  options: { closeModal?: boolean } = {},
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
    if (options.closeModal) {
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
    applyUiStatePatch(state, uiState);
    render();
  });

  orca.on('theme', () => {
    render();
  });
}

bindPanelEvents(getRoot(), state, orca, {
  render,
  refreshBacklog,
  executeMutation,
  triggerTransition,
  syncUiState,
});
subscribeWorkerPosts();
void loadInitial();
