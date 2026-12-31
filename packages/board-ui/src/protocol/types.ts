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

/** A project open in the host, named for the user. `key` is null when it has no board. */
export interface ProjectInfo {
  key: string | null;
  name: string;
  path: string;
}

export interface BacklogSnapshot {
  status: SnapshotStatus;
  /** Canonical real path of the backlog directory: the identity of the project. Null when none. */
  projectKey?: string | null;
  /** The snapshot is of the project the user is looking at (a sidebar follows only these). */
  active?: boolean;
  /** The project the snapshot is about when it has no board (shown on the set-up screen). */
  project?: ProjectInfo | null;
  /** Other projects open in the host that do have a board. */
  otherBoards?: ProjectInfo[];
  errorCode?: string;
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
  /** Project the state belongs to; carried by requests and by the `backlog.uiState` event. */
  projectKey?: string | null;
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

export interface OpenBoardPayload {
  /** Project whose large view opens; absent means the active project. */
  projectKey?: string | null;
}

export interface OpenBoardResponse {
  ok: boolean;
  path?: string;
  error?: string;
}

export interface SelectTicketPayload {
  projectKey?: string | null;
  ticketId: TicketId | null;
  fromSurface: PluginSurface;
}

export interface SelectTicketResponse {
  ok: boolean;
  selectedTicketId: TicketId | null;
  panelVisible: boolean;
}

export interface TicketSelectedEvent {
  projectKey?: string | null;
  ticketId: TicketId | null;
  fromSurface: PluginSurface;
  probeId?: string;
}

export interface PanelAckPayload {
  probeId: string;
  visible: boolean;
}

export interface PrUpdatedEvent {
  projectKey?: string | null;
  prStates: Record<number, PrStatusInfo>;
}

export interface AgentUpdatedEvent {
  projectKey?: string | null;
  agentsByTicketId: Record<string, LiveAgentInfo | null>;
  linksByTicketId: Record<string, TicketLinks>;
}
