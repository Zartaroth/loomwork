import {
  applyDorToTransitions,
  createBacklogSnapshot as createSharedBacklogSnapshot,
  resolveGithubRepoUrl,
} from '@loomwork/board-ui/backend';
import type { BacklogSnapshot } from '@loomwork/board-ui';
import {
  resolveTicketLinks,
  resolveTicketLiveAgent,
  type TrackedAgentRecord,
} from '../domain/agent-status.ts';
import type { OrcaWorkerApi, WorkspaceListItem } from '../types/orca-api.ts';
import { OWNER_ACTOR } from './identity.ts';
import type { ResolvedBacklogLocation } from './location.ts';
import type { PrStatusCache } from './pr-cache.ts';

export { applyDorToTransitions };

export async function createBacklogSnapshot(options: {
  orca: OrcaWorkerApi;
  located: ResolvedBacklogLocation;
  agentRecords: readonly TrackedAgentRecord[];
  workspaces: readonly WorkspaceListItem[];
  prCache: PrStatusCache;
  onGithubUrlResolved: (url: string | null) => void;
}): Promise<BacklogSnapshot> {
  const { orca, located, agentRecords, workspaces, prCache, onGithubUrlResolved } = options;

  return createSharedBacklogSnapshot({
    location: located,
    actor: OWNER_ACTOR,
    enricher: {
      resolveGithubRepoUrl: async (config, mainWorktreeDir) => {
        const url = await resolveGithubRepoUrl(config, mainWorktreeDir);
        onGithubUrlResolved(url);
        return url;
      },
      resolveLiveAgent: (fm) => resolveTicketLiveAgent(fm, agentRecords, workspaces),
      resolvePrStatus: (pr) => prCache.getCached(pr),
      resolveLinks: (fm, liveAgent, prStatus, githubRepoUrl) =>
        resolveTicketLinks(fm, liveAgent, workspaces, githubRepoUrl, prStatus?.url ?? null),
      onLoaded: ({ prNumbers, mainWorktreeDir }) => {
        prCache.scheduleRefresh(prNumbers, mainWorktreeDir, orca.storage, (updates) => {
          orca.panels.post('backlog.prUpdated', { prStates: updates });
        });
      },
    },
  });
}
