import {
  BacklogError,
  assertBacklogInitialized,
  withSyncLockOrCoalesce,
  type BacklogService,
} from '@loomwork/core';
import { resolveGitHubTarget } from '../mapping/index.ts';
import type { GitHubPort } from '../port/index.ts';
import { runSingleSyncPass } from './sync-pass.ts';
import {
  createCoalescedSyncResult,
  mergeSyncPassResults,
  type SyncOptions,
  type SyncResult,
} from './sync-types.ts';

export { runGithubSyncInit } from '../init/index.ts';

/**
 * Runs the scoped sync between the local backlog and GitHub Projects.
 * In real mode it acquires `.loomwork/.sync.lock` and coalesces concurrent requests via `.sync-requested`.
 */
export async function runGithubSync(
  service: BacklogService,
  github: GitHubPort,
  options: SyncOptions = {},
): Promise<SyncResult> {
  const dryRun = Boolean(options.dryRun);
  const config = await service.getConfig();

  if (!dryRun && !config.github.projectId) {
    throw new BacklogError(
      'NOT_INITIALIZED',
      'The github section of loomwork.yaml must be initialized first. Run "loomwork sync --init" first.',
    );
  }

  const { owner, repo } = await resolveGitHubTarget(service, config, options.owner, options.repo);

  if (dryRun) {
    return runSingleSyncPass(service, github, true, config, owner, repo);
  }

  const locations = await service.resolveLocations();
  assertBacklogInitialized(locations.backlogDir, locations.mainWorktreeDir);

  const passes: SyncResult[] = [];
  const lockRes = await withSyncLockOrCoalesce(
    locations.backlogDir,
    async () => {
      const passConfig = await service.getConfig();
      const passResult = await runSingleSyncPass(service, github, false, passConfig, owner, repo);
      passes.push(passResult);
      return passResult;
    },
    options.syncLockOptions,
  );

  if (lockRes.coalesced) {
    return createCoalescedSyncResult(owner, repo, config);
  }

  return mergeSyncPassResults(passes);
}
