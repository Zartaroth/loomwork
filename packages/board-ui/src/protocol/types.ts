import type {
  ActorContext,
  AllowedTransitionOption,
  BacklogConfig,
  DorReport,
  EpicId,
  EpicStatus,
  ProposeType,
  SupportedStatusLanguage,
  TicketArea,
  TicketFrontmatter,
  TicketId,
  TicketPhase,
  TicketPriority,
  TicketRole,
  TicketSections,
  TicketSize,
  TicketStatus,
  TicketType,
  WipSummary,
} from '@loomwork/core';

export type LiveAgentTone = 'accent' | 'warning' | 'danger' | 'success' | 'neutral';
export type LiveAgentState = 'working' | 'waiting' | 'blocked' | 'done';

export interface LiveAgentInfo {
  state: LiveAgentState;
  label: string;
  tone: LiveAgentTone;
  pulse: boolean;
  terminalId: string | null;
  sessionId: string | null;
  workspaceId: string | null;
  title: string | null;
  updatedAt: number;
}

export type PrBadgeState =
  'open' | 'draft' | 'review' | 'changes_requested' | 'approved' | 'merged' | 'closed';

export interface PrStatusInfo {
  pr: number;
  state: PrBadgeState;
  label: string;
  url: string | null;
  checkedAt: number;
}

export interface PendingDepInfo {
  id: TicketId;
  status: TicketStatus | 'missing';
  done: boolean;
}

export interface TicketLinks {
  prUrl: string | null;
  worktreeWorkspaceId: string | null;
  workerTerminalId: string | null;
}

export interface TicketActionPermissions {
  edit: boolean;
  comment: boolean;
  approve: boolean;
  reject: boolean;
}

export interface TicketCardDto {
  frontmatter: TicketFrontmatter;
  body: string;
  sections: TicketSections;
  allowedTransitions: readonly AllowedTransitionOption[];
  depsInfo: readonly PendingDepInfo[];
  pendingDepsCount: number;
  liveAgent: LiveAgentInfo | null;
  prStatus: PrStatusInfo | null;
  links: TicketLinks;
  permissions: TicketActionPermissions;
  /** Definition of Ready (§4.5) of the ticket; the panel shows it as a warning in `ready`. */
  dor?: DorReport | null;
}

export type SnapshotStatus = 'ready' | 'not-initialized' | 'error';

export interface EpicSummaryDto {
  id: EpicId;
  title: string;
  status: EpicStatus;
}

export interface BacklogSnapshot {
  status: SnapshotStatus;
  backlogDir: string | null;
  mainWorktreeDir: string | null;
  source: 'setting' | 'workspace' | 'none';
  language?: SupportedStatusLanguage;
  errorMessage?: string;
  actor: ActorContext;
  config: BacklogConfig | null;
  epics?: EpicSummaryDto[];
  tickets: TicketCardDto[];
  checkIssuesCount: number;
  /** WIP counters (§4.6) of the whole backlog. */
  wip?: WipSummary | null;
  updatedAt: string;
}

export type PhaseFilterValue = 'all' | TicketPhase;

export interface BoardFilters {
  phase: PhaseFilterValue;
  role: 'all' | TicketRole;
  area: 'all' | TicketArea;
  type: 'all' | TicketType;
  priority: 'all' | TicketPriority;
  search: string;
}

export interface PhaseSummary {
  key: string;
  phase: PhaseFilterValue;
  label: string;
  shortLabel: string;
  total: number;
  doneCount: number;
  percent: number;
  countsByStatus: Record<TicketStatus, number>;
}

export interface CreateTicketPayload {
  title: string;
  type: TicketType;
  phase: TicketPhase;
  area: TicketArea[];
  role: TicketRole;
  size: TicketSize;
  priority: TicketPriority;
  deps: TicketId[];
  branch: string | null;
  spec?: string;
  body: string;
}

export interface EditTicketPayload {
  id: TicketId;
  title?: string;
  type?: TicketType;
  phase?: TicketPhase;
  area?: TicketArea[];
  role?: TicketRole;
  size?: TicketSize;
  priority?: TicketPriority;
  deps?: TicketId[];
  parent?: TicketId | null;
  branch?: string | null;
  pr?: number | null;
  spec?: string;
  body?: string;
}

export interface MoveTicketPayload {
  id: TicketId;
  to: TicketStatus;
  reason?: string;
  pr?: number;
  branch?: string;
}

export interface ConvertProposalPayload {
  id: TicketId;
  parent: TicketId | null;
  type: ProposeType;
  phase: TicketPhase;
  area: TicketArea[];
  role: TicketRole;
  size: TicketSize;
  priority: TicketPriority;
  markReady?: boolean;
}

export interface PanelUiState {
  discardedExpanded?: boolean;
  kanbanColumnsExpanded?: Partial<Record<TicketStatus, boolean>>;
  collapsedListGroups?: Partial<Record<TicketStatus, boolean>>;
  filters?: BoardFilters;
  rejectedDragNotice?: {
    ticketId: TicketId;
    from: TicketStatus;
    to: TicketStatus;
    reason: string;
  } | null;
}

export type PluginSurface = 'panel' | 'editor';

export interface BoardMutationResponse {
  ok: boolean;
  snapshot?: BacklogSnapshot;
  errorCode?: string;
  errorMessage?: string;
}

export interface OpenBoardResponse {
  ok: boolean;
  path?: string;
  error?: string;
}

export interface SelectTicketPayload {
  ticketId: TicketId | null;
  fromSurface: PluginSurface;
}

export interface SelectTicketResponse {
  ok: boolean;
  selectedTicketId: TicketId | null;
  panelVisible: boolean;
}

export interface TicketSelectedEvent {
  ticketId: TicketId | null;
  fromSurface: PluginSurface;
  probeId?: string;
}

export interface PanelAckPayload {
  probeId: string;
  visible: boolean;
}

export interface PrUpdatedEvent {
  prStates: Record<number, PrStatusInfo>;
}

export interface AgentUpdatedEvent {
  agentsByTicketId: Record<string, LiveAgentInfo | null>;
  linksByTicketId: Record<string, TicketLinks>;
}
