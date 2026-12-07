import type {
  ActorContext,
  AgentName,
  BacklogConfig,
  ProposeType,
  Ticket,
  TicketArea,
  TicketFrontmatter,
  TicketGithubRef,
  TicketId,
  TicketPhase,
  TicketPriority,
  TicketSize,
  TicketStatus,
  TicketType,
} from '../domain/types.ts';
import type { ActorResolutionPort, OrcaCliPort } from '../infra/actor.ts';
import type { GitPort } from '../infra/git.ts';
import type { LockOptions } from '../infra/lock.ts';

export interface BacklogServiceOptions {
  cwd?: string;
  backlogDir?: string;
  mainWorktreeDir?: string;
  env?: NodeJS.ProcessEnv;
  actorResolver?: ActorResolutionPort;
  actorOverride?: ActorContext;
  orca?: OrcaCliPort;
  git?: GitPort;
  disablePush?: boolean;
  lockOptions?: LockOptions;
  now?: () => Date;
}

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
  spec?: string;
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
  spec?: string;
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
  spec?: string;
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

/**
 * Contexto que recibe cada operación de escritura, ya dentro del bloqueo del backlog.
 */
export interface LockedBacklogContext {
  backlogDir: string;
  byId: ReadonlyMap<TicketId, TicketFrontmatter>;
  config: BacklogConfig;
  actor: ActorContext;
  timestamp: string;
}
