import type {
  SupportedStatusLanguage,
  TicketFrontmatter,
  TicketId,
  TicketStatus,
} from '@loomwork/core';
import { resolveLocaleLanguage } from '../i18n/resolve.ts';
import {
  DEFAULT_FILTERS,
  isKanbanColumnCollapsed,
  isListGroupCollapsed,
  type BoardViewMode,
} from '../domain/index.ts';
import type {
  AgentUpdatedEvent,
  BacklogSnapshot,
  BoardCapabilities,
  BoardFilters,
  BoardMode,
  PanelUiState,
  PluginSurface,
  PrUpdatedEvent,
  TicketCardDto,
} from '../protocol/index.ts';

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
  surface: BoardMode | PluginSurface;
  capabilities: BoardCapabilities;
  /** The host serves a read-only board: no view renders a control that writes. */
  readOnly: boolean;
  /** Effective UI language resolved by the mount layer (`en` or `es`). */
  uiLanguage?: SupportedStatusLanguage;
  viewportWidth: number;
  loading: boolean;
  busy: boolean;
  snapshot: BacklogSnapshot | null;
  filters: BoardFilters;
  compactFiltersOpen: boolean;
  discardedExpanded: boolean;
  kanbanColumnsExpanded: Partial<Record<TicketStatus, boolean>>;
  collapsedListGroups: Partial<Record<TicketStatus, boolean>>;
  focusedTicketId: TicketId | null;
  selectedTicketId: TicketId | null;
  editorFallbackDrawerOpen: boolean;
  proposalsOpen: boolean;
  draggingTicketId: TicketId | null;
  dragOverColumn: TicketStatus | null;
  rejectedDrag: RejectedDragBanner | null;
  errorBanner: string | null;
  /** Why the surface shows no board at all (a large view that cannot tell its project). */
  fatalMessage: string | null;
  modal: ActiveModal;
}

export function createInitialPanelState(options?: {
  surface?: BoardMode | PluginSurface;
  mode?: BoardMode;
  capabilities?: Partial<BoardCapabilities>;
  viewportWidth?: number;
  readOnly?: boolean;
}): PanelAppState {
  const surface = options?.mode ?? options?.surface ?? 'sidebar';
  return {
    surface,
    capabilities: {
      openWorktree: options?.capabilities?.openWorktree ?? false,
      focusWorkerChat: options?.capabilities?.focusWorkerChat ?? false,
      openBoard: options?.capabilities?.openBoard ?? surface !== 'editor',
      openProjectBoard: options?.capabilities?.openProjectBoard ?? false,
      setLanguage: options?.capabilities?.setLanguage ?? false,
    },
    readOnly: options?.readOnly ?? false,
    viewportWidth: options?.viewportWidth ?? 1024,
    loading: true,
    busy: false,
    snapshot: null,
    filters: { ...DEFAULT_FILTERS },
    compactFiltersOpen: false,
    discardedExpanded: false,
    kanbanColumnsExpanded: {},
    collapsedListGroups: {},
    focusedTicketId: null,
    selectedTicketId: null,
    editorFallbackDrawerOpen: false,
    proposalsOpen: false,
    draggingTicketId: null,
    dragOverColumn: null,
    rejectedDrag: null,
    errorBanner: null,
    fatalMessage: null,
    modal: { kind: 'none' },
  };
}

export function resolveStateLanguage(
  state: Pick<PanelAppState, 'uiLanguage' | 'snapshot'>,
): SupportedStatusLanguage {
  return (
    state.uiLanguage ??
    state.snapshot?.language ??
    resolveLocaleLanguage(state.snapshot?.config?.project.language) ??
    'en'
  );
}

export function findTicketCard(state: PanelAppState, id: TicketId | null): TicketCardDto | null {
  if (!id || !state.snapshot) {
    return null;
  }
  return state.snapshot.tickets.find((item) => item.frontmatter.id === id) ?? null;
}

export function applyUiStatePatch(state: PanelAppState, patch: PanelUiState): void {
  if (patch.discardedExpanded !== undefined) {
    state.discardedExpanded = patch.discardedExpanded;
  }
  if (patch.kanbanColumnsExpanded !== undefined) {
    state.kanbanColumnsExpanded = { ...patch.kanbanColumnsExpanded };
  }
  if (patch.collapsedListGroups !== undefined) {
    state.collapsedListGroups = { ...patch.collapsedListGroups };
  }
  if (patch.filters !== undefined) {
    const rawFilters = patch.filters as Partial<BoardFilters> & { agent?: string };
    const { agent: _legacyAgent, ...restFilters } = rawFilters;
    state.filters = { ...DEFAULT_FILTERS, ...restFilters };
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
 * Returns the ordered list of visible cards for navigation with `j`/`k`.
 */
export function getVisibleTicketOrder(
  grouped: Record<TicketStatus, TicketCardDto[]>,
  statuses: readonly TicketStatus[],
  options: {
    mode: BoardViewMode;
    discardedExpanded: boolean;
    kanbanColumnsExpanded?: Partial<Record<TicketStatus, boolean>>;
    collapsedListGroups: Partial<Record<TicketStatus, boolean>>;
  },
): TicketFrontmatter['id'][] {
  const ids: TicketFrontmatter['id'][] = [];
  for (const status of statuses) {
    if (options.mode === 'list') {
      if (isListGroupCollapsed(status, options.collapsedListGroups)) {
        continue;
      }
    } else if (
      isKanbanColumnCollapsed(status, grouped[status].length, {
        discardedExpanded: options.discardedExpanded,
        kanbanColumnsExpanded: options.kanbanColumnsExpanded ?? {},
      })
    ) {
      continue;
    }
    for (const card of grouped[status]) {
      ids.push(card.frontmatter.id);
    }
  }
  return ids;
}
