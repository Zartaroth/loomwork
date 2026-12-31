import {
  applyDorToTransitions,
  createBacklogSnapshot as createSharedBacklogSnapshot,
  resolveGithubRepoUrl,
} from '@loomwork/board-ui/backend';
import type { BacklogSnapshot, ProjectInfo } from '@loomwork/board-ui';
import {
  resolveTicketLinks,
  resolveTicketLiveAgent,
  type TrackedAgentRecord,
} from '../domain/agent-status.ts';
import type { OrcaWorkerApi, WorkspaceListItem } from '../types/orca-api.ts';
import { OWNER_ACTOR } from './identity.ts';
import type { PrStatusCache, PrUpdateListener } from './pr-cache.ts';
import type { ProjectLocation } from './projects/registry.ts';
import { recordsOfWorkspaces } from './projects/scope.ts';

export { applyDorToTransitions };

export interface ProjectSnapshotOptions {
  orca: OrcaWorkerApi;
  /** The board to read; null builds the screen of a project that has none. */
  location: ProjectLocation | null;
  /** Whether this is the project the user is looking at. */
  active: boolean;
  /** Project without a board: what the set-up screen names. */
  project?: ProjectInfo | null;
  otherBoards?: ProjectInfo[];
  errorMessage?: string;
  errorCode?: string;
  /** Requested key when the project cannot be shown (stale or unknown). */
  requestedKey?: string | null;
  agentRecords: readonly TrackedAgentRecord[];
  /** Only the workspaces of this project: branches and agents never match across projects. */
  projectWorkspaces: readonly WorkspaceListItem[];
  prCache: PrStatusCache;
  onPrUpdated: PrUpdateListener;
}

export async function createProjectSnapshot(
  options: ProjectSnapshotOptions,
): Promise<BacklogSnapshot> {
  const { orca, location, agentRecords, projectWorkspaces, prCache } = options;
  const records = recordsOfWorkspaces(agentRecords, projectWorkspaces);

  const snapshot = await createSharedBacklogSnapshot({
    location: {
      backlogDir: location?.backlogDir ?? null,
      mainWorktreeDir: location?.mainWorktreeDir ?? null,
      source: location?.source ?? 'none',
      errorMessage: options.errorMessage,
    },
    actor: OWNER_ACTOR,
    enricher: location
      ? {
          resolveGithubRepoUrl: (config, mainWorktreeDir) =>
            resolveGithubRepoUrl(config, mainWorktreeDir),
          resolveLiveAgent: (fm) => resolveTicketLiveAgent(fm, records, projectWorkspaces),
          resolvePrStatus: (pr) => prCache.getCached(location.key, pr),
          resolveLinks: (fm, liveAgent, prStatus, githubRepoUrl) =>
            resolveTicketLinks(
              fm,
              liveAgent,
              projectWorkspaces,
              githubRepoUrl,
              prStatus?.url ?? null,
            ),
          onLoaded: ({ prNumbers, mainWorktreeDir }) => {
            prCache.scheduleRefresh(
              location.key,
              prNumbers,
              mainWorktreeDir,
              orca.storage,
              options.onPrUpdated,
            );
          },
        }
      : undefined,
  });

  const projectKey = location?.key ?? snapshot.projectKey ?? options.requestedKey ?? null;
  return {
    ...snapshot,
    projectKey,
    active: options.active,
    ...(options.errorCode ? { errorCode: options.errorCode } : {}),
    ...(location
      ? {}
      : { project: options.project ?? null, otherBoards: options.otherBoards ?? [] }),
  };
}
