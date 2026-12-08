import type {
  EpicHistoryAction,
  EpicStatus,
  HistoryAction,
  HistoryRuleVersion,
  PhaseConfig,
  RosterConfig,
  TicketArea,
  TicketAssignee,
  TicketGithubRef,
  TicketId,
  TicketPhase,
  TicketPriority,
  TicketSize,
  TicketStatus,
  TicketType,
} from '../shared/index.ts';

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
 * Status definition in `loomwork.yaml` v1 / `backlog.yaml`.
 */
export interface LegacyStatusConfig {
  id: LegacySpanishStatus;
  column: string;
  description: string;
}

/**
 * Legacy assignable agents (schemas v1–v3, kept only for migrations).
 */
export const LEGACY_AGENT_NAMES = ['agy', 'sonnet', 'haiku', 'opus', 'titular'] as const;
export type LegacyAgentName = (typeof LEGACY_AGENT_NAMES)[number];

/**
 * Legacy actors (schemas v1–v3, kept only for migrations).
 */
export const LEGACY_ACTOR_NAMES = ['agy', 'sonnet', 'haiku', 'opus', 'titular', 'sistema'] as const;
export type LegacyActorName = (typeof LEGACY_ACTOR_NAMES)[number];

/**
 * Legacy roles (schemas v1–v3, kept only for migrations).
 */
export const LEGACY_ACTOR_ROLES = ['titular', 'opus', 'worker', 'sistema'] as const;
export type LegacyActorRole = (typeof LEGACY_ACTOR_ROLES)[number];

export interface TicketComment {
  at: string;
  by: LegacyActorName;
  text: string;
}

export interface LegacyHistoryEntry {
  at: string;
  by: LegacyActorName;
  action: HistoryAction;
  from?: TicketStatus;
  to?: TicketStatus;
  reason?: string;
  pr?: number;
  rules?: HistoryRuleVersion;
}

export interface LegacyEpicHistoryEntry {
  at: string;
  by: LegacyActorName;
  action: EpicHistoryAction;
  from?: EpicStatus;
  to?: EpicStatus;
  reason?: string;
}

export interface TicketFrontmatterV3 {
  id: TicketId;
  epic?: `EPIC-${string}`;
  title: string;
  type: TicketType;
  phase: TicketPhase;
  area: TicketArea[];
  agent: LegacyAgentName;
  size: TicketSize;
  priority: TicketPriority;
  status: TicketStatus;
  deps: TicketId[];
  parent: TicketId | null;
  assignee: TicketAssignee | null;
  branch: string | null;
  pr: number | null;
  github: TicketGithubRef | null;
  created: { at: string; by: LegacyActorName };
  history: LegacyHistoryEntry[];
}

export interface TicketFrontmatterV2 extends TicketFrontmatterV3 {
  comments: TicketComment[];
}

export interface BacklogConfigV3 {
  schemaVersion: 3;
  project: { name: string; ticketPrefix: string; language: string };
  phases: PhaseConfig[];
  statuses: { id: TicketStatus; column: string; description: string }[];
  fields: {
    types: TicketType[];
    areas: TicketArea[];
    agents: LegacyAgentName[];
    sizes: TicketSize[];
    priorities: TicketPriority[];
  };
  roles: Record<LegacyActorRole, string>;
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
  wip?: Record<string, unknown>;
  dor?: Record<string, unknown>;
  tdd?: Record<string, unknown>;
}

export interface BacklogConfigV2 extends Omit<BacklogConfigV3, 'schemaVersion'> {
  schemaVersion: 2;
}

export interface BacklogConfigV1 extends Omit<BacklogConfigV3, 'schemaVersion' | 'statuses'> {
  schemaVersion: 1;
  statuses: LegacyStatusConfig[];
}

export interface LegacyBacklogConfig {
  version: number;
  project: { name: string; ticketPrefix: string };
  phases: PhaseConfig[];
  statuses: LegacyStatusConfig[];
  fields: {
    types: TicketType[];
    areas: TicketArea[];
    agents: LegacyAgentName[];
    sizes: TicketSize[];
    priorities: TicketPriority[];
  };
  roles: Record<LegacyActorRole, string>;
  github: {
    owner: string | null;
    repo: string | null;
    projectNumber: number | null;
    projectId: string | null;
    projectTitle?: string;
    fieldIds: Record<string, string>;
  };
}
