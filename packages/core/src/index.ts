export { BacklogError, type BacklogErrorCode } from './domain/errors.ts';
export {
  ACTOR_NAMES,
  ACTOR_ROLES,
  AGENT_NAMES,
  HISTORY_ACTIONS,
  PROPOSE_TYPES,
  TICKET_AREAS,
  TICKET_PRIORITIES,
  TICKET_SIZES,
  TICKET_STATUSES,
  TICKET_TYPES,
  type ActorContext,
  type ActorName,
  type ActorRole,
  type AgentName,
  type BacklogConfig,
  type HistoryAction,
  type HistoryEntry,
  type PhaseConfig,
  type ProposeType,
  type StatusConfig,
  type Ticket,
  type TicketArea,
  type TicketAssignee,
  type TicketComment,
  type TicketCreated,
  type TicketFrontmatter,
  type TicketGithubRef,
  type TicketId,
  type TicketPhase,
  type TicketPriority,
  type TicketSize,
  type TicketStatus,
  type TicketType,
} from './domain/types.ts';
export {
  ActorNameSchema,
  ActorRoleSchema,
  AgentNameSchema,
  BacklogConfigSchema,
  HistoryActionSchema,
  HistoryEntrySchema,
  TICKET_ID_REGEX,
  TicketAreaSchema,
  TicketAssigneeSchema,
  TicketCommentSchema,
  TicketCreatedSchema,
  TicketFrontmatterSchema,
  TicketGithubRefSchema,
  TicketIdSchema,
  TicketPhaseSchema,
  TicketPrioritySchema,
  TicketSizeSchema,
  TicketStatusSchema,
  TicketTypeSchema,
} from './domain/schema.ts';
export {
  canonicalizeFrontmatter,
  normalizeMarkdownBody,
  parseBacklogConfig,
  parseTicket,
  serializeBacklogConfig,
  serializeTicket,
} from './domain/codec.ts';
export {
  STATE_TRANSITIONS,
  findTransitionSpec,
  getOutgoingTransitions,
  type TransitionSpec,
} from './domain/state-machine.ts';
export {
  ACTION_PERMISSIONS,
  actorNameToRole,
  canActorPerformAction,
  evaluateTransition,
  getAllowedTransitions,
  isTicketOwnedByActor,
  type ActionPermissionSpec,
  type AllowedTransitionOption,
  type BacklogAction,
  type PermissionCheckResult,
  type TransitionEvaluation,
  type TransitionEvaluationOptions,
} from './domain/permissions.ts';
export {
  CliOrcaAdapter,
  OrcaActorResolver,
  mapOrcaAgentToActorName,
  parseWorkerShowResponse,
  type ActorResolutionPort,
  type OrcaCliPort,
  type OrcaWorkerDetail,
  type OrcaWorkerSummary,
} from './infra/actor.ts';
export { CliGitAdapter, formatBacklogCommitMessage, type GitPort } from './infra/git.ts';
export { allocateNextTicketId, formatTicketId, readNextIdNumber } from './infra/id-allocator.ts';
export { withBacklogLock, type LockOptions } from './infra/lock.ts';
export {
  ensureBaseFiles,
  listTicketFiles,
  readAllTickets,
  readBacklogConfig,
  readTicket,
  ticketAbsolutePath,
  ticketRelativePath,
  writeBacklogConfig,
  writeTicket,
  type RawTicketEntry,
} from './infra/storage.ts';
export {
  assertBacklogInitialized,
  listGitWorktrees,
  parseWorktreeListPorcelain,
  resolveBacklogLocations,
  type BacklogLocations,
  type WorktreeEntry,
} from './infra/worktree.ts';
export { buildBoardSummary, type BoardColumn, type BoardSummary } from './core/board.ts';
export { runBacklogCheck, type CheckIssue, type CheckResult } from './core/check.ts';
export { DEFAULT_BACKLOG_CONFIG, DEFAULT_BACKLOG_README } from './core/init-config.ts';
export { BacklogService, type BacklogServiceOptions } from './core/service.ts';
export type {
  CreateTicketInput,
  EditTicketInput,
  InitBacklogResult,
  ListTicketsFilter,
  MoveTicketOptions,
  MutationResult,
  ProposeTicketInput,
} from './core/service-types.ts';
