import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const BACKLOG_BRANCH = 'loomwork';
const GIT_TIMEOUT_MS = 120_000;

export interface BacklogSource {
  /** Folder of the clone: the root of the `loomwork` branch (it holds `loomwork.yaml`). */
  readonly dir: string;
  /** Fetches the branch and fast-forwards the clone. True when the tree changed. */
  refresh(): Promise<boolean>;
  dispose(): Promise<void>;
}

export interface BacklogSourceOptions {
  /** Git URL or local path of the repository that holds the `loomwork` branch. */
  source: string;
  /** Folder for the clone; by default a new temporary folder removed on dispose. */
  cacheDir?: string;
}

async function git(cwd: string | null, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', [...args], {
    ...(cwd ? { cwd } : {}),
    encoding: 'utf8',
    timeout: GIT_TIMEOUT_MS,
    // isolated-env: allow — production git call; the board clones the operator's own source.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  return stdout.trim();
}

/**
 * Clones the `loomwork` branch of `source` into the cache and keeps it current. The clone is the
 * board's own copy: the source repository is only read (clone and fetch), never committed to.
 */
export async function openBacklogSource(options: BacklogSourceOptions): Promise<BacklogSource> {
  const ownsCache = options.cacheDir === undefined;
  const cacheRoot = options.cacheDir
    ? path.resolve(options.cacheDir)
    : await fs.mkdtemp(path.join(os.tmpdir(), 'loomwork-board-'));
  const dir = path.join(cacheRoot, 'backlog');
  await fs.mkdir(cacheRoot, { recursive: true });

  if (existsSync(path.join(dir, '.git'))) {
    await git(dir, ['remote', 'set-url', 'origin', options.source]);
  } else {
    await git(null, [
      'clone',
      '--quiet',
      '--branch',
      BACKLOG_BRANCH,
      '--single-branch',
      '--no-tags',
      '--',
      options.source,
      dir,
    ]);
  }

  let queue: Promise<unknown> = Promise.resolve();

  async function refreshNow(): Promise<boolean> {
    await git(dir, ['fetch', '--quiet', '--no-tags', 'origin', BACKLOG_BRANCH]);
    const [headCommit, fetchedCommit] = await Promise.all([
      git(dir, ['rev-parse', 'HEAD']),
      git(dir, ['rev-parse', 'FETCH_HEAD']),
    ]);
    if (headCommit === fetchedCommit) {
      return false;
    }
    const [headTree, fetchedTree] = await Promise.all([
      git(dir, ['rev-parse', 'HEAD^{tree}']),
      git(dir, ['rev-parse', 'FETCH_HEAD^{tree}']),
    ]);
    try {
      await git(dir, ['merge', '--quiet', '--ff-only', 'FETCH_HEAD']);
    } catch {
      // The source history was rewritten: the clone is only a cache, so follow it.
      await git(dir, ['reset', '--quiet', '--hard', 'FETCH_HEAD']);
    }
    return headTree !== fetchedTree;
  }

  return {
    dir,
    refresh() {
      const next = queue.then(refreshNow, refreshNow);
      queue = next.catch(() => undefined);
      return next;
    },
    async dispose() {
      await queue.catch(() => undefined);
      if (ownsCache) {
        await fs.rm(cacheRoot, { recursive: true, force: true });
      }
    },
  };
}
