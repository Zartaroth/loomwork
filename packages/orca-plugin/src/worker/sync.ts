import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { buildSanitizedPluginEnv } from './identity.ts';

export type SpawnDetachedFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => Pick<ChildProcess, 'unref'>;

/**
 * Starts `pnpm backlog sync --quiet` in the background (detached) after a panel mutation.
 * It does not wait or block the panel, and it is skipped if `BACKLOG_DISABLE_SYNC=1`.
 */
export function triggerDetachedBacklogSync(options: {
  repoRootDir: string | null;
  env?: NodeJS.ProcessEnv;
  spawnFn?: SpawnDetachedFn;
}): boolean {
  const env = options.env ?? process.env;
  const disabled =
    env.BACKLOG_DISABLE_SYNC === '1' || env.BACKLOG_DISABLE_SYNC?.toLowerCase() === 'true';

  if (disabled || !options.repoRootDir) {
    return false;
  }

  const spawnImpl: SpawnDetachedFn =
    options.spawnFn ?? ((cmd, args, opts) => spawn(cmd, [...args], opts));

  try {
    const child = spawnImpl('pnpm', ['backlog', 'sync', '--quiet'], {
      cwd: options.repoRootDir,
      env: buildSanitizedPluginEnv(env),
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}
