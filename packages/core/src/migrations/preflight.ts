import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { BacklogError } from '../domain/index.ts';
import {
  LEGACY_BACKLOG_BRANCH,
  LEGACY_BACKLOG_DIR,
  LOOMWORK_BRANCH,
  LOOMWORK_DIR,
  listGitWorktrees,
} from '../infra/index.ts';

const execFileAsync = promisify(execFile);

/** Files the backlog itself creates and ignores: they do not make the tree dirty. */
const TRANSIENT_FILES = new Set(['.lock', '.sync.lock', '.sync-requested']);

export interface PreflightOptions {
  mainWorktreeDir: string;
  env: NodeJS.ProcessEnv;
}

async function git(cwd: string, env: NodeJS.ProcessEnv, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, env, encoding: 'utf8' });
  return stdout;
}

async function checkGitIdentity(options: PreflightOptions): Promise<void> {
  for (const ident of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
    try {
      await git(options.mainWorktreeDir, options.env, ['var', ident]);
    } catch {
      throw new BacklogError(
        'GIT_ERROR',
        'Pre-flight failed: git has no identity (user.name / user.email), so the migration commit would fail. Nothing was changed. ' +
          'Fix: run `git config user.name "Your Name"` and `git config user.email "you@example.com"` ' +
          '(or set GIT_AUTHOR_NAME, GIT_AUTHOR_EMAIL, GIT_COMMITTER_NAME and GIT_COMMITTER_EMAIL), then run it again.',
      );
    }
  }
}

/** The directories that hold the backlog worktree, legacy or current. */
async function findBacklogDirs(mainWorktreeDir: string): Promise<string[]> {
  const dirs = new Set<string>();
  for (const worktree of await listGitWorktrees(mainWorktreeDir)) {
    if (
      worktree.branch === `refs/heads/${LEGACY_BACKLOG_BRANCH}` ||
      worktree.branch === `refs/heads/${LOOMWORK_BRANCH}`
    ) {
      dirs.add(path.resolve(worktree.path));
    }
  }
  for (const name of [LOOMWORK_DIR, LEGACY_BACKLOG_DIR]) {
    const dir = path.join(mainWorktreeDir, name);
    if (existsSync(dir)) dirs.add(path.resolve(dir));
  }
  return [...dirs].filter((dir) => existsSync(dir));
}

async function checkNoLockHeld(dir: string): Promise<void> {
  let raw: string;
  try {
    raw = await fs.readFile(path.join(dir, '.lock'), 'utf8');
  } catch {
    return;
  }
  let parsed: { owner?: string; expiresAt?: number };
  try {
    parsed = JSON.parse(raw) as { owner?: string; expiresAt?: number };
  } catch {
    return;
  }
  const owner = parsed.owner ?? 'unknown';
  if (Date.now() > (parsed.expiresAt ?? 0)) return;
  throw new BacklogError(
    'LOCK_TIMEOUT',
    `Pre-flight failed: the backlog lock "${path.join(dir, '.lock')}" is held by "${owner}". Nothing was changed. ` +
      'Fix: wait for that command to finish and run it again.',
  );
}

async function checkCleanTree(dir: string, env: NodeJS.ProcessEnv): Promise<void> {
  const status = await git(dir, env, ['status', '--porcelain']);
  const dirty = status
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .filter((line) => !TRANSIENT_FILES.has(line.slice(3).trim()));
  if (dirty.length === 0) return;
  throw new BacklogError(
    'GIT_ERROR',
    `Pre-flight failed: "${dir}" has uncommitted changes (${dirty.length}): ${dirty
      .slice(0, 5)
      .map((line) => line.trim())
      .join(', ')}. Nothing was changed. ` +
      `Fix: commit them (git -C ${dir} commit -am "…"), stash them or discard them, then run it again.`,
  );
}

/**
 * Checks everything a migration needs before it changes anything: a git identity, a clean
 * backlog worktree and no backlog lock held. A failed check changes nothing and names the fix.
 */
export async function runMigrationPreflight(options: PreflightOptions): Promise<void> {
  await checkGitIdentity(options);
  for (const dir of await findBacklogDirs(options.mainWorktreeDir)) {
    await checkNoLockHeld(dir);
    await checkCleanTree(dir, options.env);
  }
}
