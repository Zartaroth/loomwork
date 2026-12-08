import type { ContractFileResult } from '../domain/test-contract.ts';
import type { VerifyEvidenceEntry } from '../domain/test-runner.ts';
import type {
  ActorContext,
  BacklogConfig,
  Epic,
  EpicFrontmatter,
  EpicId,
  EpicStatus,
  ProposeType,
  Ticket,
  TicketArea,
  TicketFrontmatter,
  TicketGithubRef,
  TicketId,
  TicketPhase,
  TicketPriority,
  TicketRole,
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
  epic?: EpicId;
  phase?: TicketPhase;
  area?: TicketArea[];
  critical?: boolean;
  role?: TicketRole;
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
  epic?: EpicId | null;
  phase?: TicketPhase;
  area?: TicketArea[];
  critical?: boolean;
  role?: TicketRole;
  size?: TicketSize;
  priority?: TicketPriority;
  spec?: string;
  body?: string;
}

export interface EditTicketInput {
  title?: string;
  type?: TicketType;
  epic?: EpicId | null;
  phase?: TicketPhase;
  area?: TicketArea[];
  critical?: boolean | null;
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

export interface ListTicketsFilter {
  epic?: EpicId;
  phase?: TicketPhase;
  status?: TicketStatus;
  role?: TicketRole;
  area?: TicketArea;
  mine?: boolean;
}

export interface MoveTicketOptions {
  reason?: string;
  pr?: number;
  branch?: string;
  /** Solo el Owner: pasa por encima del límite WIP en `start` y queda en el historial. */
  force?: boolean;
}

export interface RedTicketOptions {
  commit?: string;
}

export interface UnlockTestOptions {
  file: string;
  reason: string;
}

export interface TestTicketOptions {
  all?: boolean;
}

export interface MutationImportInput {
  reportPath: string;
  parent: TicketId;
  max?: number;
  minSurvivors?: number;
}

export interface MutationImportResult {
  reportHash: string;
  parent: TicketId;
  totalFiles: number;
  eligibleFiles: number;
  proposed: MutationResult[];
  skippedAlreadyImported: string[];
  skippedByMax: string[];
}

export interface VerifyContractResult extends MutationResult {
  ok: boolean;
  contractOk: boolean;
  redCommit: string;
  resolvedRedCommit: string;
  rebased: boolean;
  files: ContractFileResult[];
  evidence: VerifyEvidenceEntry[];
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

export interface ConfigGetResult {
  key: string;
  value: unknown;
}

export interface ConfigSetResult {
  key: string;
  value: unknown;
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

export interface EpicProgress {
  done: number;
  total: number;
}

export interface CreateEpicInput {
  title: string;
  phase?: TicketPhase;
  sdd?: string | null;
  body?: string;
}

export interface EditEpicInput {
  title?: string;
  phase?: TicketPhase;
  sdd?: string | null;
  body?: string;
}

export interface ListEpicsFilter {
  status?: EpicStatus;
}

export interface EpicListEntry {
  epic: Epic;
  progress: EpicProgress;
}

export interface EpicDetail {
  epic: Epic;
  progress: EpicProgress;
  tickets: TicketFrontmatter[];
  ticketsByStatus: Record<TicketStatus, TicketFrontmatter[]>;
}

export interface EpicMutationResult {
  epic: Epic;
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
  epicsById: ReadonlyMap<EpicId, EpicFrontmatter>;
  config: BacklogConfig;
  actor: ActorContext;
  timestamp: string;
}
