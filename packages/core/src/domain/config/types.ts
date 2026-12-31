import type {
  ActorRole,
  PhaseConfig,
  RosterConfig,
  StatusConfig,
  TicketArea,
  TicketPriority,
  TicketSize,
  TicketType,
} from '../shared/index.ts';
import type { TddConfigInput } from '../tdd/index.ts';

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

/** Who merges a pull request once it is reviewed (`workflow.merge`). */
export type MergeRule = 'owner' | 'orchestrator';

/** `workflow` section of `loomwork.yaml`: rules of the project that the instructions repeat. */
export interface WorkflowConfigInput {
  merge?: MergeRule;
}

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
  /** Optional: AI tools to generate instructions for; overrides the roster tools. */
  agents?: { tools?: string[] };
  /** Optional: project rules; `merge` defaults to `owner`. */
  workflow?: WorkflowConfigInput;
}

export type LoomworkConfig = BacklogConfig;
