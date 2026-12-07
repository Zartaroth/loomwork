import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { BacklogError } from '../domain/errors.ts';
import { LEGACY_BACKLOG_BRANCH, LOOMWORK_BRANCH } from './storage-constants.ts';
import { listGitWorktrees } from './worktree.ts';

const execFileAsync = promisify(execFile);

const MAX_HEADER_LENGTH = 100;
const COMMIT_PREFIX = 'chore(backlog): ';
const PUSH_PENDING_FILE = '.push-pending';

/**
 * Formatea un mensaje de commit compatible con `commitlint.config.cjs` (`chore(backlog): ...`, <= 100 chars).
 */
export function formatBacklogCommitMessage(summary: string): string {
  const singleLine = summary.replace(/\s+/g, ' ').trim();
  const maxSummary = MAX_HEADER_LENGTH - COMMIT_PREFIX.length;
  const bounded =
    singleLine.length <= maxSummary
      ? singleLine
      : `${singleLine.slice(0, Math.max(1, maxSummary - 1)).trimEnd()}…`;
  return `${COMMIT_PREFIX}${bounded}`;
}

/**
 * Indica si `relPath` existe en `HEAD` del repositorio del backlog.
 */
export async function isPathInHead(backlogDir: string, relPath: string): Promise<boolean> {
  try {
    await execFileAsync('git', ['cat-file', '-e', `HEAD:${relPath}`], { cwd: backlogDir });
    return true;
  } catch {
    return false;
  }
}

/**
 * Retira `paths` del índice, dejándolos como en `HEAD` (no toca el árbol de trabajo).
 */
export async function unstagePaths(backlogDir: string, paths: readonly string[]): Promise<void> {
  if (paths.length === 0) {
    return;
  }
  await runGit(backlogDir, ['reset', '-q', '--', ...paths]);
}

export interface GitPort {
  ensureWorktree(options: {
    mainWorktreeDir: string;
    backlogDir: string;
  }): Promise<{ createdWorktree: boolean; createdBranch: boolean }>;
  commit(options: {
    backlogDir: string;
    paths: readonly string[];
    message: string;
  }): Promise<{ committed: boolean; sha: string | null }>;
  triggerPush(options: { backlogDir: string; disablePush?: boolean }): Promise<{
    started: boolean;
    retriedPending: boolean;
  }>;
  hasPendingPush(backlogDir: string): boolean;
  getOriginUrl?(cwd: string): Promise<string | null>;
}

async function runGit(cwd: string, args: readonly string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', [...args], {
      cwd,
      encoding: 'utf8',
    });
    return stdout;
  } catch (error) {
    const err = error as { stderr?: string; message?: string };
    const detail = err.stderr?.trim() || err.message || String(error);
    throw new BacklogError('GIT_ERROR', `Error ejecutando git ${args.join(' ')}: ${detail}`);
  }
}

async function refExists(cwd: string, ref: string): Promise<boolean> {
  try {
    await execFileAsync('git', ['show-ref', '--verify', '--quiet', ref], { cwd });
    return true;
  } catch {
    return false;
  }
}

async function hasOriginRemote(cwd: string): Promise<boolean> {
  try {
    await execFileAsync('git', ['remote', 'get-url', 'origin'], { cwd });
    return true;
  } catch {
    return false;
  }
}

/**
 * Adaptador git real sobre la rama huérfana `loomwork` y su worktree `.loomwork/`.
 */
export class CliGitAdapter implements GitPort {
  private readonly env: NodeJS.ProcessEnv;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.env = env;
  }

  async ensureWorktree(options: {
    mainWorktreeDir: string;
    backlogDir: string;
  }): Promise<{ createdWorktree: boolean; createdBranch: boolean }> {
    const { mainWorktreeDir, backlogDir } = options;
    const worktrees = await listGitWorktrees(mainWorktreeDir);
    const existing = worktrees.find((w) => w.branch === `refs/heads/${LOOMWORK_BRANCH}`);

    if (existing) {
      if (path.resolve(existing.path) !== path.resolve(backlogDir)) {
        throw new BacklogError(
          'GIT_ERROR',
          `La rama "${LOOMWORK_BRANCH}" ya tiene un worktree registrado en "${existing.path}" en lugar de "${backlogDir}".`,
        );
      }
      if (existsSync(backlogDir)) {
        return { createdWorktree: false, createdBranch: false };
      }
      await runGit(mainWorktreeDir, ['worktree', 'prune']);
    }

    const localBranchExists = await refExists(mainWorktreeDir, `refs/heads/${LOOMWORK_BRANCH}`);
    if (localBranchExists) {
      await runGit(mainWorktreeDir, ['worktree', 'add', backlogDir, LOOMWORK_BRANCH]);
      return { createdWorktree: true, createdBranch: false };
    }

    const remoteBranchExists = await refExists(
      mainWorktreeDir,
      `refs/remotes/origin/${LOOMWORK_BRANCH}`,
    );
    if (remoteBranchExists) {
      await runGit(mainWorktreeDir, [
        'worktree',
        'add',
        '-b',
        LOOMWORK_BRANCH,
        backlogDir,
        `origin/${LOOMWORK_BRANCH}`,
      ]);
      return { createdWorktree: true, createdBranch: true };
    }

    const legacyLocalExists = await refExists(
      mainWorktreeDir,
      `refs/heads/${LEGACY_BACKLOG_BRANCH}`,
    );
    const legacyRemoteExists = await refExists(
      mainWorktreeDir,
      `refs/remotes/origin/${LEGACY_BACKLOG_BRANCH}`,
    );
    if (legacyLocalExists || legacyRemoteExists) {
      throw new BacklogError(
        'MIGRATION_REQUIRED',
        `Se detectó la rama heredada "${LEGACY_BACKLOG_BRANCH}". Ejecuta "pnpm lw migrate" antes de inicializar "${LOOMWORK_BRANCH}".`,
      );
    }

    await runGit(mainWorktreeDir, [
      'worktree',
      'add',
      '--orphan',
      '-b',
      LOOMWORK_BRANCH,
      backlogDir,
    ]);
    return { createdWorktree: true, createdBranch: true };
  }

  async commit(options: {
    backlogDir: string;
    paths: readonly string[];
    message: string;
  }): Promise<{ committed: boolean; sha: string | null }> {
    const { backlogDir, paths, message } = options;
    if (paths.length === 0) {
      return { committed: false, sha: null };
    }

    await runGit(backlogDir, ['add', '--', ...paths]);

    let hasChanges = false;
    try {
      await execFileAsync('git', ['diff', '--cached', '--quiet'], { cwd: backlogDir });
    } catch {
      hasChanges = true;
    }

    if (!hasChanges) {
      return { committed: false, sha: null };
    }

    const formattedMessage = formatBacklogCommitMessage(message);
    await runGit(backlogDir, ['commit', '-m', formattedMessage]);
    const sha = (await runGit(backlogDir, ['rev-parse', 'HEAD'])).trim();
    return { committed: true, sha };
  }

  hasPendingPush(backlogDir: string): boolean {
    return existsSync(path.join(backlogDir, PUSH_PENDING_FILE));
  }

  async getOriginUrl(cwd: string): Promise<string | null> {
    try {
      const url = await runGit(cwd, ['remote', 'get-url', 'origin']);
      const trimmed = url.trim();
      return trimmed.length > 0 ? trimmed : null;
    } catch {
      return null;
    }
  }

  async triggerPush(options: { backlogDir: string; disablePush?: boolean }): Promise<{
    started: boolean;
    retriedPending: boolean;
  }> {
    const { backlogDir, disablePush } = options;
    const envDisabled =
      this.env.BACKLOG_DISABLE_PUSH === '1' ||
      this.env.BACKLOG_DISABLE_PUSH?.toLowerCase() === 'true';

    if (disablePush || envDisabled) {
      return { started: false, retriedPending: false };
    }

    if (!(await hasOriginRemote(backlogDir))) {
      return { started: false, retriedPending: false };
    }

    const pendingPath = path.join(backlogDir, PUSH_PENDING_FILE);
    const retriedPending = existsSync(pendingPath);
    await fs.writeFile(pendingPath, `${new Date().toISOString()}\n`, 'utf8');

    const script = `git -C "$1" push origin ${LOOMWORK_BRANCH} >/dev/null 2>&1 && rm -f "$1/.push-pending" || touch "$1/.push-pending"`;
    const child = spawn('sh', ['-c', script, '_', backlogDir], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();

    return { started: true, retriedPending };
  }
}
