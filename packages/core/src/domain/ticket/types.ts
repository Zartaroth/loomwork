import type {
  ActorName,
  EpicId,
  HistoryAction,
  HistoryRuleVersion,
  TicketArea,
  TicketAssignee,
  TicketCreated,
  TicketGithubRef,
  TicketId,
  TicketPhase,
  TicketPriority,
  TicketRole,
  TicketSize,
  TicketStatus,
  TicketType,
} from '../shared/index.ts';
import type { TicketTdd } from '../tdd/index.ts';
import type { ForeignHistoryEntry } from './history-entry.ts';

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
  /** The GitHub issue a proposal was imported from; approving it links `github` to that issue. */
  importedFrom?: TicketImportedFrom;
  tdd?: TicketTdd;
  created: TicketCreated;
  history: HistoryEntry[];
}

/**
 * Where an imported proposal came from. It is not a sync reference: `github` stays null until the
 * proposal is approved, so a rejected import never touches the original issue.
 */
export interface TicketImportedFrom {
  issue: number;
  url: string;
}

/**
 * Full ticket: validated frontmatter, canonical Markdown body and its four sections.
 */
export interface Ticket {
  frontmatter: TicketFrontmatter;
  body: string;
  sections: TicketSections;
}
