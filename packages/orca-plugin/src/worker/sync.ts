import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { accessSync, constants, existsSync } from 'node:fs';
import path from 'node:path';
import { buildSanitizedPluginEnv } from './identity.ts';

export type SpawnDetachedFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => Pick<ChildProcess, 'unref'>;

const loggedMissingSyncRepos = new Set<string>();

function isExecutableFile(filePath: string): boolean {
  if (!existsSync(filePath)) {
    return false;
  }
  if (process.platform === 'win32') {
    return true;
  }
  try {
    accessSync(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveLoomworkBinary(repoRootDir: string, env: NodeJS.ProcessEnv): string | null {
  const binNames = process.platform === 'win32' ? ['loomwork.cmd', 'loomwork.exe'] : ['loomwork'];

  for (const binName of binNames) {
    const localBin = path.join(repoRootDir, 'node_modules', '.bin', binName);
    if (isExecutableFile(localBin)) {
      return localBin;
    }
  }

  const pathValue = env.PATH ?? '';
  for (const dir of pathValue.split(path.delimiter)) {
    if (!dir) {
      continue;
    }
    for (const binName of binNames) {
      const candidate = path.join(dir, binName);
      if (isExecutableFile(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

/**
 * Starts `loomwork sync --quiet` in the background (detached) after a panel mutation.
 * Resolves `<repo>/node_modules/.bin/loomwork` first, then `loomwork` on `PATH`;
 * if neither exists it skips and logs once. Skipped when `LOOMWORK_DISABLE_SYNC=1`.
 */
export function triggerDetachedBacklogSync(options: {
  repoRootDir: string | null;
  env?: NodeJS.ProcessEnv;
  spawnFn?: SpawnDetachedFn;
  log?: (message: string) => void;
}): boolean {
  const env = options.env ?? process.env;
  const disabled =
    env.LOOMWORK_DISABLE_SYNC === '1' || env.LOOMWORK_DISABLE_SYNC?.toLowerCase() === 'true';

  if (disabled || !options.repoRootDir) {
    return false;
  }

  const command = resolveLoomworkBinary(options.repoRootDir, env);
  if (!command) {
    if (!loggedMissingSyncRepos.has(options.repoRootDir)) {
      loggedMissingSyncRepos.add(options.repoRootDir);
      options.log?.(
        'Skipping background sync: loomwork binary was not found in node_modules/.bin or PATH.',
      );
    }
    return false;
  }

  const spawnImpl: SpawnDetachedFn =
    options.spawnFn ?? ((cmd, args, opts) => spawn(cmd, [...args], opts));

  try {
    const child = spawnImpl(command, ['sync', '--quiet'], {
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
