import { spawn, type SpawnOptions } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type SpawnDetachedFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => { unref(): void };

export function isBackgroundSyncDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.BACKLOG_DISABLE_SYNC === '1' || env.BACKLOG_DISABLE_SYNC?.toLowerCase() === 'true') {
    return true;
  }
  if (env.VITEST === 'true' && env.BACKLOG_FORCE_SYNC !== '1') {
    return true;
  }
  return false;
}

function resolveCliEntryPath(): string {
  const currentFile = fileURLToPath(import.meta.url);
  const ext = path.extname(currentFile);
  if (ext === '.mjs') {
    return currentFile;
  }
  const targetExt = ext === '.js' ? '.js' : '.ts';
  return path.resolve(path.dirname(currentFile), `main${targetExt}`);
}

function filterSafeExecArgv(execArgv: readonly string[]): string[] {
  const filtered: string[] = [];
  for (let i = 0; i < execArgv.length; i += 1) {
    const arg = execArgv[i];
    if (!arg) {
      continue;
    }
    if (arg === '-e' || arg === '--eval' || arg === '-p' || arg === '--print') {
      i += 1;
      continue;
    }
    if (arg.startsWith('--eval=') || arg.startsWith('--print=')) {
      continue;
    }
    filtered.push(arg);
  }
  return filtered;
}

/**
 * Lanza `backlog sync --quiet` en segundo plano (desacoplado) tras una operación de escritura.
 */
export function triggerBackgroundSync(options: {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  spawnImpl?: SpawnDetachedFn;
  entryPath?: string;
}): boolean {
  const env = options.env ?? process.env;
  if (isBackgroundSyncDisabled(env)) {
    return false;
  }

  const spawnImpl: SpawnDetachedFn =
    options.spawnImpl ?? ((cmd, args, opts) => spawn(cmd, [...args], opts));
  const entryPath = options.entryPath ?? resolveCliEntryPath();
  const args = [...filterSafeExecArgv(process.execArgv), entryPath, 'sync', '--quiet'];

  try {
    const child = spawnImpl(process.execPath, args, {
      cwd: options.cwd,
      env,
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}
