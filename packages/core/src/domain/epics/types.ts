import type {
  ActorName,
  EpicHistoryAction,
  EpicId,
  EpicStatus,
  TicketCreated,
} from '../shared/index.ts';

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
 * GitHub issue mirror metadata for an epic (`github.issue`).
 */
export interface EpicGithubRef {
  issue: number;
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
  github?: EpicGithubRef | null;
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
