import type { BacklogService } from '../core/service.ts';
import type { BacklogConfig, TicketId } from '../domain/types.ts';
import { DEFAULT_GITHUB_OWNER, DEFAULT_GITHUB_REPO, parseGitHubRemoteUrl } from './mapping.ts';

export interface SyncOptions {
  owner?: string;
  repo?: string;
  dryRun?: boolean;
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
  let owner = explicitOwner ?? config.github.owner;
  let repo = explicitRepo ?? config.github.repo;

  if (!owner || !repo) {
    const originUrl = await service.getOriginUrl();
    const parsed = originUrl ? parseGitHubRemoteUrl(originUrl) : null;
    owner = owner ?? parsed?.owner ?? DEFAULT_GITHUB_OWNER;
    repo = repo ?? parsed?.repo ?? DEFAULT_GITHUB_REPO;
  }

  return { owner, repo };
}
