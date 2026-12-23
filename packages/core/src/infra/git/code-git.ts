import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BacklogError } from '../../domain/index.ts';

const execFileAsync = promisify(execFile);
const MAX_DIFF_BUFFER = 50 * 1024 * 1024;

async function runCodeGit(cwd: string, args: readonly string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', [...args], {
      cwd,
      encoding: 'utf8',
      maxBuffer: MAX_DIFF_BUFFER,
    });
    return stdout;
  } catch (error) {
    const err = error as { stderr?: string; message?: string };
    const detail = err.stderr?.trim() || err.message || String(error);
    throw new BacklogError('GIT_ERROR', `git ${args.join(' ')} failed: ${detail}`);
  }
}

/**
 * Resolves a reference or SHA to the full commit SHA in the code worktree.
 */
export async function resolveCodeCommitSha(repoDir: string, ref: string): Promise<string> {
  const out = await runCodeGit(repoDir, ['rev-parse', '--verify', `${ref}^{commit}`]);
  return out.trim();
}

/**
 * Returns the SHA and commit timestamp (in ms) of `HEAD` in the code worktree.
 */
export async function getCodeHeadInfo(
  repoDir: string,
): Promise<{ sha: string; committedAtMs: number }> {
  const out = await runCodeGit(repoDir, ['log', '-1', '--format=%H%n%cI', 'HEAD']);
  const [sha = '', iso = ''] = out.trim().split('\n');
  const parsedMs = Date.parse(iso);
  return {
    sha: sha.trim(),
    committedAtMs: Number.isNaN(parsedMs) ? 0 : parsedMs,
  };
}

/**
 * Lists the files added or modified in commit `sha` (with support for a root commit).
 */
export async function listCommitAddedOrModifiedFiles(
  repoDir: string,
  sha: string,
): Promise<string[]> {
  const out = await runCodeGit(repoDir, [
    'diff-tree',
    '--root',
    '--no-commit-id',
    '--name-only',
    '-r',
    '--diff-filter=AM',
    sha,
  ]);
  const paths = out
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\\/g, '/'))
    .filter((line) => line.length > 0);
  return [...new Set(paths)].sort();
}

/**
 * Tells whether `ancestorSha` is an ancestor of `descendantRef` (default `HEAD`).
 */
export async function isCommitAncestor(
  repoDir: string,
  ancestorSha: string,
  descendantRef = 'HEAD',
): Promise<boolean> {
  try {
    await execFileAsync('git', ['merge-base', '--is-ancestor', ancestorSha, descendantRef], {
      cwd: repoDir,
    });
    return true;
  } catch (error) {
    const err = error as { code?: number | string };
    if (err.code === 1) {
      return false;
    }
    return false;
  }
}

/**
 * Reads the content of `relPath` at the given commit or ref, or `null` if it does not exist.
 */
export async function readFileAtCodeCommit(
  repoDir: string,
  ref: string,
  relPath: string,
): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('git', ['show', `${ref}:${relPath}`], {
      cwd: repoDir,
      encoding: 'utf8',
      maxBuffer: MAX_DIFF_BUFFER,
    });
    return stdout;
  } catch {
    return null;
  }
}

/**
 * If `oldPath` was renamed between `fromSha` and `toRef`, returns the new path; otherwise `null`.
 */
export async function findRenamedContractTarget(
  repoDir: string,
  fromSha: string,
  toRef: string,
  oldPath: string,
): Promise<string | null> {
  const out = await runCodeGit(repoDir, ['diff', '--name-status', '-M', fromSha, toRef]);
  for (const line of out.split(/\r?\n/)) {
    const parts = line.split('\t');
    if (parts.length >= 3 && parts[0]?.startsWith('R') && parts[1] === oldPath) {
      return parts[2] ?? null;
    }
  }
  return null;
}

const DEFAULT_BASE_BRANCH_CANDIDATES = [
  'origin/develop',
  'origin/main',
  'develop',
  'main',
] as const;

async function tryResolveCommitSha(repoDir: string, ref: string): Promise<string | null> {
  try {
    const out = await runCodeGit(repoDir, ['rev-parse', '--verify', `${ref}^{commit}`]);
    return out.trim() || null;
  } catch {
    return null;
  }
}

/**
 * Resolves the base branch (`tdd.baseBranch`, or `origin/develop` / `origin/main` / `develop` / `main`)
 * and computes its `git merge-base` with `HEAD`.
 */
export async function resolveBaseAndMergeBase(
  repoDir: string,
  configuredBaseBranch?: string,
): Promise<{ baseRef: string; mergeBaseSha: string }> {
  let baseRef: string | null = null;
  let baseCommitSha: string | null = null;

  if (configuredBaseBranch?.trim()) {
    const trimmed = configuredBaseBranch.trim();
    const resolved = await tryResolveCommitSha(repoDir, trimmed);
    if (!resolved) {
      throw new BacklogError(
        'GIT_ERROR',
        `The configured base branch "${trimmed}" does not exist in the repository.`,
      );
    }
    baseRef = trimmed;
    baseCommitSha = resolved;
  } else {
    for (const candidate of DEFAULT_BASE_BRANCH_CANDIDATES) {
      const resolved = await tryResolveCommitSha(repoDir, candidate);
      if (resolved) {
        baseRef = candidate;
        baseCommitSha = resolved;
        break;
      }
    }
  }

  if (!baseRef || !baseCommitSha) {
    throw new BacklogError(
      'GIT_ERROR',
      'Could not resolve the base branch (tried: origin/develop, origin/main, develop, main). Set tdd.baseBranch in loomwork.yaml.',
    );
  }

  try {
    const mergeBaseOut = await runCodeGit(repoDir, ['merge-base', baseRef, 'HEAD']);
    const mergeBaseSha = mergeBaseOut.trim();
    return { baseRef, mergeBaseSha: mergeBaseSha || baseCommitSha };
  } catch {
    return { baseRef, mergeBaseSha: baseCommitSha };
  }
}

/**
 * Lists the changed files (including working tree changes and untracked files,
 * excluding deleted ones) between `mergeBaseSha` and the current state of the worktree.
 */
export async function listChangedFilesSinceBase(
  repoDir: string,
  mergeBaseSha: string,
): Promise<string[]> {
  const [diffOut, untrackedOut] = await Promise.all([
    runCodeGit(repoDir, ['diff', '--name-only', '--diff-filter=d', mergeBaseSha]),
    runCodeGit(repoDir, ['ls-files', '--others', '--exclude-standard']),
  ]);

  const paths = [...diffOut.split(/\r?\n/), ...untrackedOut.split(/\r?\n/)]
    .map((line) => line.trim().replace(/\\/g, '/'))
    .filter(
      (line) =>
        line.length > 0 &&
        !line.endsWith('/') &&
        line !== '.loomwork' &&
        !line.startsWith('.loomwork/') &&
        line !== '.backlog' &&
        !line.startsWith('.backlog/'),
    );
  return [...new Set(paths)].sort();
}
