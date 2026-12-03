import type {
  AgentName,
  BacklogConfig,
  ProposeType,
  Ticket,
  TicketArea,
  TicketGithubRef,
  TicketId,
  TicketPhase,
  TicketPriority,
  TicketSize,
  TicketStatus,
  TicketType,
} from '../domain/types.ts';

export interface CreateTicketInput {
  title: string;
  type: TicketType;
  phase?: TicketPhase;
  area?: TicketArea[];
  agent?: AgentName;
  size?: TicketSize;
  priority?: TicketPriority;
  deps?: TicketId[];
  parent?: TicketId | null;
  branch?: string | null;
  body?: string;
}

export interface ProposeTicketInput {
  parent: TicketId;
  type: ProposeType;
  title: string;
  phase?: TicketPhase;
  area?: TicketArea[];
  agent?: AgentName;
  size?: TicketSize;
  priority?: TicketPriority;
  body?: string;
}

export interface EditTicketInput {
  title?: string;
  type?: TicketType;
  phase?: TicketPhase;
  area?: TicketArea[];
  agent?: AgentName;
  size?: TicketSize;
  priority?: TicketPriority;
  deps?: TicketId[];
  parent?: TicketId | null;
  branch?: string | null;
  pr?: number | null;
  body?: string;
}

export interface ListTicketsFilter {
  phase?: TicketPhase;
  status?: TicketStatus;
  agent?: AgentName;
  area?: TicketArea;
  mine?: boolean;
}

export interface MoveTicketOptions {
  reason?: string;
  pr?: number;
  branch?: string;
}

export interface MutationResult {
  ticket: Ticket;
  commitSha: string | null;
  pushStarted: boolean;
  retriedPendingPush: boolean;
}

export interface InitBacklogResult {
  backlogDir: string;
  mainWorktreeDir: string;
  createdWorktree: boolean;
  createdBranch: boolean;
  createdFiles: string[];
  commitSha: string | null;
  alreadyInitialized: boolean;
}

export interface SaveGithubConfigResult {
  config: BacklogConfig;
  commitSha: string | null;
  pushStarted: boolean;
  retriedPendingPush: boolean;
}

export interface TicketGithubRefUpdate {
  id: TicketId;
  github: TicketGithubRef;
}

export interface SaveTicketGithubRefsResult {
  updatedIds: TicketId[];
  commitSha: string | null;
  pushStarted: boolean;
  retriedPendingPush: boolean;
}
