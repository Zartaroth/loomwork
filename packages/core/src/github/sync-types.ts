import type { BacklogService } from '../core/service.ts';
import type { BacklogConfig, TicketId } from '../domain/types.ts';
import type { SyncLockOptions } from '../infra/lock.ts';
import { parseGitHubRemoteUrl } from './mapping.ts';

export interface SyncOptions {
  owner?: string;
  repo?: string;
  dryRun?: boolean;
  syncLockOptions?: SyncLockOptions;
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
  | 'transition-hecho'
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

export async function resolveGitHubTarget(
  service: BacklogService,
  config: BacklogConfig,
  explicitOwner?: string,
  explicitRepo?: string,
): Promise<{ owner: string; repo: string }> {
  let owner: string | null | undefined = explicitOwner ?? config.github.owner;
  let repo: string | null | undefined = explicitRepo ?? config.github.repo;

  if (!owner || !repo) {
    const originUrl = await service.getOriginUrl();
    const parsed = originUrl ? parseGitHubRemoteUrl(originUrl) : null;
    owner = owner ?? parsed?.owner;
    repo = repo ?? parsed?.repo;
  }

  if (!owner || !repo) {
    throw new Error(
      'No se pudo determinar el owner/repo de GitHub: configura el remote origin o pasa --owner y --repo.',
    );
  }

  return { owner, repo };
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
    throw new Error('Se esperaba al menos una pasada de sincronización.');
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
