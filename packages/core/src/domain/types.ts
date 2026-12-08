import type { ForeignHistoryEntry } from './history-entry.ts';
import type { TddConfigInput, TicketTdd } from './tdd-types.ts';
export {
  TDD_POLICY_VALUES,
  type TddConfigInput,
  type TddPolicyValue,
  type TddTypePolicyInput,
  type TicketTdd,
  type TicketTddRed,
  type TicketTddUnlock,
  type TicketTddVerified,
} from './tdd-types.ts';

/**
 * Types allowed for a ticket in the YAML frontmatter (§2.2).
 */
export const TICKET_TYPES = ['feature', 'bug', 'fix', 'chore', 'docs', 'spike'] as const;
export type TicketType = (typeof TICKET_TYPES)[number];

/**
 * Types allowed when proposing a ticket with `propose` (§5, without `spike`).
 */
export const PROPOSE_TYPES = ['feature', 'bug', 'fix', 'chore', 'docs'] as const;
export type ProposeType = (typeof PROPOSE_TYPES)[number];

/**
 * Area of a ticket: lowercase kebab-case, declared in `fields.areas` of `loomwork.yaml`.
 */
export type TicketArea = string;

export {
  LEGACY_ACTOR_NAMES,
  LEGACY_ACTOR_ROLES,
  LEGACY_AGENT_NAMES,
  type BacklogConfigV1,
  type BacklogConfigV2,
  type BacklogConfigV3,
  type LegacyActorName,
  type LegacyActorRole,
  type LegacyAgentName,
  type LegacyBacklogConfig,
  type LegacyEpicHistoryEntry,
  type LegacyHistoryEntry,
  type TicketComment,
  type TicketFrontmatterV2,
  type TicketFrontmatterV3,
} from './legacy-types.ts';

/**
 * Default worker tiers in the roster (`orchestrator` and `owner` are not worker tiers).
 */
export const DEFAULT_ROSTER_TIERS = ['builder', 'solver', 'runner'] as const;

/**
 * Default roster keys in `loomwork.yaml`.
 */
export const ROSTER_ROLES = ['orchestrator', 'builder', 'solver', 'runner'] as const;
export type RosterRole = string;

/**
 * Role that can be assigned to a ticket: any roster key or `owner`.
 */
export type TicketRole = string;

/**
 * Actors that can be recorded in `created.by`, `history[].by` and `## Log` entries.
 */
export type ActorName = 'owner' | 'orchestrator' | 'system' | `worker:${string}`;

/**
 * Authorization roles recognized by the permission matrix (§4.4).
 */
export const ACTOR_ROLES = ['owner', 'orchestrator', 'worker', 'system'] as const;
export type ActorRole = (typeof ACTOR_ROLES)[number];

/**
 * Rule that decided the identity of the calling actor.
 */
export type ActorResolutionRule =
  'worktree' | 'orca-worker' | 'env' | 'orca-session' | 'main-checkout' | 'override' | 'system';

/**
 * Estimated sizes of a ticket.
 */
export const TICKET_SIZES = ['S', 'M', 'L', 'XL'] as const;
export type TicketSize = (typeof TICKET_SIZES)[number];

/**
 * Priority levels.
 */
export const TICKET_PRIORITIES = ['alta', 'media', 'baja'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

/**
 * The 10 statuses of the backlog flow (§4.3).
 */
export const TICKET_STATUSES = [
  'proposed',
  'backlog',
  'ready',
  'planning',
  'plan-review',
  'in-progress',
  'blocked',
  'in-review',
  'done',
  'discarded',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export function isTicketStatus(value: unknown): value is TicketStatus {
  return typeof value === 'string' && (TICKET_STATUSES as readonly string[]).includes(value);
}

/**
 * Legacy Spanish statuses (schema v1 and `.backlog/backlog.yaml`).
 */
// Spanish status keys as stored in v1 backlogs on disk. They must match that data, so they are not translated.
export const LEGACY_SPANISH_STATUSES = [
  'propuesta',
  'backlog',
  'listo',
  'en-curso',
  'bloqueado',
  'en-revision',
  'hecho',
  'descartado',
] as const;
export type LegacySpanishStatus = (typeof LEGACY_SPANISH_STATUSES)[number];

/**
 * Actions recorded in the history of a ticket.
 */
export const HISTORY_ACTIONS = [
  'create',
  'propose',
  'move',
  'approve',
  'reject',
  'edit',
  'assign',
  'plan',
  'task',
  'log',
  'report',
  'red',
  'verify',
  'unlock-test',
] as const;
export type HistoryAction = (typeof HISTORY_ACTIONS)[number];

/**
 * Canonical names of the four sections of a ticket body.
 */
export const TICKET_SECTION_NAMES = ['spec', 'plan', 'log', 'report'] as const;
export type TicketSectionName = (typeof TICKET_SECTION_NAMES)[number];

/**
 * Structured content of the four sections of a ticket.
 */
export interface TicketSections {
  spec: string;
  plan: string;
  log: string;
  report: string;
}

/**
 * Single task inside the `## Plan` section.
 */
export interface PlanTask {
  id: string;
  number: number;
  done: boolean;
  text: string;
}

/**
 * Single entry inside the `## Log` section.
 */
export interface LogEntry {
  at: string;
  by: ActorName;
  text: string;
}

/**
 * Rules version with which a legacy history entry was recorded.
 */
export type HistoryRuleVersion = 'v1';

/**
 * Ticket identifier in the format `<PREFIX>-NNNN`; the prefix is `project.ticketPrefix`.
 */
export type TicketId = `${string}-${string}`;

/**
 * Possible epic statuses.
 */
export const EPIC_STATUSES = ['open', 'closed', 'discarded'] as const;
export type EpicStatus = (typeof EPIC_STATUSES)[number];

/**
 * Epic identifier in the format `EPIC-<nn>` (at least 2 digits, growing when needed).
 */
export type EpicId = `EPIC-${string}`;

/**
 * Actions recorded in the history of an epic.
 */
export const EPIC_HISTORY_ACTIONS = ['create', 'edit', 'close', 'discard', 'reopen'] as const;
export type EpicHistoryAction = (typeof EPIC_HISTORY_ACTIONS)[number];

/**
 * Single history entry of an epic.
 */
export interface EpicHistoryEntry {
  at: string;
  by: ActorName;
  action: EpicHistoryAction;
  from?: EpicStatus;
  to?: EpicStatus;
  reason?: string;
}

/**
 * Full frontmatter of an `epics/EPIC-<nn>.md` file.
 */
export interface EpicFrontmatter {
  id: EpicId;
  title: string;
  phase?: number | null;
  sdd?: string | null;
  status: EpicStatus;
  created: TicketCreated;
  history: EpicHistoryEntry[];
}

/**
 * Full epic: validated frontmatter and free Markdown body (objective and scope).
 */
export interface Epic {
  frontmatter: EpicFrontmatter;
  body: string;
}

/**
 * Phase id (non-negative integer declared in `phases` of `loomwork.yaml`) or `null`.
 */
export type TicketPhase = number | null;

/**
 * Current assignment of a ticket to an Orca worker.
 */
export interface TicketAssignee {
  dispatch: string | null;
  session: string | null;
  worktree?: string | null;
}

/**
 * GitHub Projects sync metadata (BK-2).
 */
export interface TicketGithubRef {
  issue: number;
  item: string | null;
}

/**
 * Record of the creation of a ticket.
 */
export interface TicketCreated {
  at: string;
  by: ActorName;
}

/**
 * Single entry of the immutable history of a ticket: a known action
 * with its typed fields, or an action written by a newer Loomwork.
 */
export type HistoryEntry = KnownHistoryEntry | ForeignHistoryEntry;

/**
 * History entry with a known action and its typed fields.
 */
export interface KnownHistoryEntry {
  at: string;
  by: ActorName;
  action: HistoryAction;
  from?: TicketStatus;
  to?: TicketStatus;
  reason?: string;
  pr?: number;
  rules?: HistoryRuleVersion;
  /** `true` when the Owner forced the transition over a limit (e.g. WIP). */
  forced?: true;
}

export interface TicketFrontmatter {
  id: TicketId;
  epic?: EpicId;
  title: string;
  type: TicketType;
  phase: TicketPhase;
  area: TicketArea[];
  critical?: boolean;
  role: TicketRole;
  size: TicketSize;
  priority: TicketPriority;
  status: TicketStatus;
  deps: TicketId[];
  parent: TicketId | null;
  assignee: TicketAssignee | null;
  branch: string | null;
  pr: number | null;
  github: TicketGithubRef | null;
  tdd?: TicketTdd;
  created: TicketCreated;
  history: HistoryEntry[];
}

/**
 * Full ticket: validated frontmatter, canonical Markdown body and its four sections.
 */
export interface Ticket {
  frontmatter: TicketFrontmatter;
  body: string;
  sections: TicketSections;
}

/**
 * Resolved identity of the actor that invokes an operation.
 */
export interface ActorContext {
  role: ActorRole;
  tier: string | null;
  actor: ActorName;
  ownedTicketId: TicketId | null;
  rule: ActorResolutionRule;
  worktree: string | null;
  sessionId: string | null;
  dispatchId: string | null;
  terminalHandle: string | null;
  orcaAgent: string | null;
  reason: string;
}

/**
 * Phase definition in `loomwork.yaml`.
 */
export interface PhaseConfig {
  id: number;
  name: string;
  description: string;
}

/**
 * Status definition in `loomwork.yaml`.
 */
export interface StatusConfig {
  id: TicketStatus;
  column: string;
  description: string;
}

/**
 * Status definition in `loomwork.yaml` v1 / `backlog.yaml`.
 */
export interface LegacyStatusConfig {
  id: LegacySpanishStatus;
  column: string;
  description: string;
}

/**
 * Single roster entry in `loomwork.yaml`.
 */
export interface RosterEntry {
  tool: string;
  model?: string;
  effort?: string;
}

/**
 * Tool and model assignment for each roster key (`orchestrator` and worker tiers).
 */
export type RosterConfig = Record<RosterRole, RosterEntry>;

/**
 * Global configuration in `.loomwork/loomwork.yaml` (schema v4).
 */
export interface BacklogConfig {
  schemaVersion: 4;
  project: {
    name: string;
    ticketPrefix: string;
    language: string;
  };
  phases: PhaseConfig[];
  statuses: StatusConfig[];
  fields: {
    types: TicketType[];
    areas: TicketArea[];
    sizes: TicketSize[];
    priorities: TicketPriority[];
  };
  roles: Record<ActorRole, string>;
  roster: RosterConfig;
  github: {
    owner: string | null;
    repo: string | null;
    projectNumber: number | null;
    projectId: string | null;
    projectTitle?: string;
    fieldIds: Record<string, string>;
  };
  orca: Record<string, unknown>;
  wip?: WipConfigInput;
  dor?: DorConfigInput;
  tdd?: TddConfigInput;
}

/**
 * `dor` section of `loomwork.yaml` (§4.5): each key is optional and takes its default value.
 */
export interface DorConfigInput {
  requiredSections?: string[];
  requireAcceptanceIds?: boolean;
  bugNeedsRegressionTest?: boolean;
}

/**
 * `wip` section of `loomwork.yaml` (§4.6): each key is optional and takes its default value.
 */
export interface WipConfigInput {
  maxActive?: number;
  maxActivePerActor?: number;
}

export type LoomworkConfig = BacklogConfig;
