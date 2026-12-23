import type {
  BacklogConfig,
  ExclusiveSyncLockOptions,
  SyncLockOptions,
  TicketId,
} from '@loomwork/core';

export interface SyncOptions {
  owner?: string;
  repo?: string;
  dryRun?: boolean;
  syncLockOptions?: SyncLockOptions;
  /** Wait/timeout rules for the exclusive lock taken by `sync --init`. */
  initLockOptions?: ExclusiveSyncLockOptions;
}

export interface SyncInitResult {
  dryRun: boolean;
  owner: string;
  repo: string;
  projectTitle: string;
  projectNumber: number | null;
  projectId: string | null;
  createdProject: boolean;
  linkedRepository: boolean;
  createdFields: string[];
  updatedFields: string[];
  createdLabels: string[];
  updatedLabels: string[];
  createdMilestones: string[];
  updatedMilestones: string[];
  configUpdated: boolean;
  commitSha: string | null;
}

export type SyncActionKind =
  | 'transition-done'
  | 'create-issue'
  | 'update-issue'
  | 'close-issue'
  | 'reopen-issue'
  | 'add-project-item'
  | 'update-project-fields'
  | 'save-github-ref';

export interface SyncTicketAction {
  ticketId: TicketId;
  kind: SyncActionKind;
  summary: string;
  issueNumber?: number;
  itemId?: string;
}

export interface SyncResult {
  dryRun: boolean;
  coalesced: boolean;
  extraPasses: number;
  owner: string;
  repo: string;
  projectInitialized: boolean;
  projectId: string | null;
  projectNumber: number | null;
  skippedProposals: TicketId[];
  transitionedToDone: TicketId[];
  createdIssues: TicketId[];
  updatedIssues: TicketId[];
  closedIssues: TicketId[];
  reopenedIssues: TicketId[];
  addedProjectItems: TicketId[];
  updatedProjectItems: TicketId[];
  savedTicketRefs: TicketId[];
  actions: SyncTicketAction[];
  warnings: string[];
  unchangedCount: number;
  commitSha: string | null;
}

export function createCoalescedSyncResult(
  owner: string,
  repo: string,
  config: BacklogConfig,
): SyncResult {
  return {
    dryRun: false,
    coalesced: true,
    extraPasses: 0,
    owner,
    repo,
    projectInitialized: config.github.projectId !== null,
    projectId: config.github.projectId,
    projectNumber: config.github.projectNumber,
    skippedProposals: [],
    transitionedToDone: [],
    createdIssues: [],
    updatedIssues: [],
    closedIssues: [],
    reopenedIssues: [],
    addedProjectItems: [],
    updatedProjectItems: [],
    savedTicketRefs: [],
    actions: [],
    warnings: [],
    unchangedCount: 0,
    commitSha: null,
  };
}

function uniqueIds(lists: readonly (readonly TicketId[])[]): TicketId[] {
  const seen = new Set<TicketId>();
  for (const list of lists) {
    for (const id of list) {
      seen.add(id);
    }
  }
  return [...seen];
}

export function mergeSyncPassResults(passes: readonly SyncResult[]): SyncResult {
  const last = passes.at(-1);
  if (!last) {
    throw new Error('Expected at least one sync pass.');
  }
  if (passes.length === 1) {
    return last;
  }

  const lastCommit = [...passes].reverse().find((p) => p.commitSha !== null)?.commitSha ?? null;
  const warnings = [...new Set(passes.flatMap((p) => p.warnings))];

  return {
    dryRun: last.dryRun,
    coalesced: false,
    extraPasses: passes.length - 1,
    owner: last.owner,
    repo: last.repo,
    projectInitialized: last.projectInitialized,
    projectId: last.projectId,
    projectNumber: last.projectNumber,
    skippedProposals: last.skippedProposals,
    transitionedToDone: uniqueIds(passes.map((p) => p.transitionedToDone)),
    createdIssues: uniqueIds(passes.map((p) => p.createdIssues)),
    updatedIssues: uniqueIds(passes.map((p) => p.updatedIssues)),
    closedIssues: uniqueIds(passes.map((p) => p.closedIssues)),
    reopenedIssues: uniqueIds(passes.map((p) => p.reopenedIssues)),
    addedProjectItems: uniqueIds(passes.map((p) => p.addedProjectItems)),
    updatedProjectItems: uniqueIds(passes.map((p) => p.updatedProjectItems)),
    savedTicketRefs: uniqueIds(passes.map((p) => p.savedTicketRefs)),
    actions: passes.flatMap((p) => p.actions),
    warnings,
    unchangedCount: last.unchangedCount,
    commitSha: lastCommit,
  };
}
