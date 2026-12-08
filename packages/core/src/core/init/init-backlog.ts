import path from 'node:path';
import {
  ensureBaseFiles,
  withBacklogLock,
  type BacklogLocations,
  type GitPort,
  type LockOptions,
} from '../../infra/index.ts';
import type { InitBacklogResult } from '../shared/index.ts';
import {
  buildBacklogConfig,
  DEFAULT_BACKLOG_README,
  type BacklogInitOptions,
} from './init-config.ts';

export async function runInitBacklog(options: {
  locations: BacklogLocations;
  git: GitPort;
  disablePush?: boolean;
  lockOptions?: LockOptions;
  init?: BacklogInitOptions;
}): Promise<InitBacklogResult> {
  const { locations, git, disablePush, lockOptions } = options;
  // Validated before touching git: invalid options never leave a half-made branch or worktree.
  const config = buildBacklogConfig({
    ...options.init,
    name: options.init?.name ?? path.basename(locations.mainWorktreeDir),
  });
  const { createdWorktree, createdBranch } = await git.ensureWorktree({
    mainWorktreeDir: locations.mainWorktreeDir,
    backlogDir: locations.backlogDir,
  });

  return withBacklogLock(
    locations.backlogDir,
    async () => {
      const createdFiles = await ensureBaseFiles(locations.backlogDir, {
        config,
        readme: DEFAULT_BACKLOG_README,
      });
      let commitSha: string | null = null;
      if (createdFiles.length > 0) {
        const commitRes = await git.commit({
          backlogDir: locations.backlogDir,
          paths: createdFiles,
          message: 'initialize backlog branch and configuration',
        });
        commitSha = commitRes.sha;
      }
      await git.triggerPush({
        backlogDir: locations.backlogDir,
        disablePush,
      });
      return {
        backlogDir: locations.backlogDir,
        mainWorktreeDir: locations.mainWorktreeDir,
        createdWorktree,
        createdBranch,
        createdFiles,
        commitSha,
        alreadyInitialized: !createdWorktree && !createdBranch && createdFiles.length === 0,
      };
    },
    { ...lockOptions, owner: 'init' },
  );
}
