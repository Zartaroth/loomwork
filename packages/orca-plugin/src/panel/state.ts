import type {
  TicketFrontmatter,
  TicketId,
  TicketStatus,
} from '../../vendor/backlog-core.d.mts';
import { DEFAULT_FILTERS } from '../domain/board-logic.ts';
import type {
  AgentUpdatedEvent,
  BacklogSnapshot,
  BoardFilters,
  PanelUiState,
  PrUpdatedEvent,
  TicketCardDto,
} from '../protocol.ts';

export type ActiveModal =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; ticketId: TicketId }
  | {
      kind: 'transition';
      ticketId: TicketId;
      from: TicketStatus;
      to: TicketStatus;
      requiresReason: boolean;
      requiresPr: boolean;
      defaultPr: number | null;
      defaultBranch: string | null;
    }
  | { kind: 'convert-proposal'; ticketId: TicketId };

export interface RejectedDragBanner {
  ticketId: TicketId;
  from: TicketStatus;
  to: TicketStatus;
  reason: string;
}

export interface PanelAppState {
  loading: boolean;
  busy: boolean;
  snapshot: BacklogSnapshot | null;
  filters: BoardFilters;
  discardedExpanded: boolean;
  focusedTicketId: TicketId | null;
  selectedTicketId: TicketId | null;
  proposalsOpen: boolean;
  draggingTicketId: TicketId | null;
  dragOverColumn: TicketStatus | null;
  rejectedDrag: RejectedDragBanner | null;
  errorBanner: string | null;
  modal: ActiveModal;
}

export function createInitialPanelState(): PanelAppState {
  return {
    loading: true,
    busy: false,
    snapshot: null,
    filters: { ...DEFAULT_FILTERS },
    discardedExpanded: false,
    focusedTicketId: null,
    selectedTicketId: null,
    proposalsOpen: false,
    draggingTicketId: null,
    dragOverColumn: null,
    rejectedDrag: null,
    errorBanner: null,
    modal: { kind: 'none' },
  };
}

export function findTicketCard(
  state: PanelAppState,
  id: TicketId | null,
): TicketCardDto | null {
  if (!id || !state.snapshot) {
    return null;
  }
  return state.snapshot.tickets.find((item) => item.frontmatter.id === id) ?? null;
}

export function applyUiStatePatch(state: PanelAppState, patch: PanelUiState): void {
  if (patch.selectedTicketId !== undefined) {
    state.selectedTicketId = patch.selectedTicketId;
  }
  if (patch.proposalsOpen !== undefined) {
    state.proposalsOpen = patch.proposalsOpen;
  }
  if (patch.discardedExpanded !== undefined) {
    state.discardedExpanded = patch.discardedExpanded;
  }
  if (patch.rejectedDragNotice !== undefined) {
    state.rejectedDrag = patch.rejectedDragNotice;
  }
}

export function applyPrUpdateToSnapshot(
  snapshot: BacklogSnapshot | null,
  event: PrUpdatedEvent,
): void {
  if (!snapshot) {
    return;
  }
  for (const ticket of snapshot.tickets) {
    const pr = ticket.frontmatter.pr;
    if (pr && event.prStates[pr]) {
      const updatedPr = event.prStates[pr];
      ticket.prStatus = updatedPr;
      if (updatedPr.url) {
        ticket.links = { ...ticket.links, prUrl: updatedPr.url };
      }
    }
  }
}

export function applyAgentUpdateToSnapshot(
  snapshot: BacklogSnapshot | null,
  event: AgentUpdatedEvent,
): void {
  if (!snapshot) {
    return;
  }
  for (const ticket of snapshot.tickets) {
    const id = ticket.frontmatter.id;
    if (id in event.agentsByTicketId) {
      ticket.liveAgent = event.agentsByTicketId[id] ?? null;
    }
    if (id in event.linksByTicketId) {
      const nextLinks = event.linksByTicketId[id];
      if (nextLinks) {
        ticket.links = nextLinks;
      }
    }
  }
}

/**
 * Devuelve la lista ordenada de tarjetas visibles para navegación con `j`/`k`.
 */
export function getVisibleTicketOrder(
  grouped: Record<TicketStatus, TicketCardDto[]>,
  statuses: readonly TicketStatus[],
  discardedExpanded: boolean,
): TicketFrontmatter['id'][] {
  const ids: TicketFrontmatter['id'][] = [];
  for (const status of statuses) {
    if (status === 'descartado' && !discardedExpanded) {
      continue;
    }
    for (const card of grouped[status]) {
      ids.push(card.frontmatter.id);
    }
  }
  return ids;
}
