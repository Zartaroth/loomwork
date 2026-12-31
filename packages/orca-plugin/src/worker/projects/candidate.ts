import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import {
  LOOMWORK_CONFIG_FILE,
  LOOMWORK_DIR,
  resolveBacklogLocations,
} from '../../../vendor/backlog-core.mjs';

export interface ResolvedPlace {
  /** Main checkout of the repository the path belongs to (a linked worktree resolves to it). */
  mainWorktreeDir: string;
  /** `.loomwork/` of that repository when it is initialized, else null. */
  backlogDir: string | null;
}

export function isInitializedBacklogDir(dirPath: string): boolean {
  return existsSync(path.join(dirPath, LOOMWORK_CONFIG_FILE));
}

/** The identity of a project: the canonical real path of its backlog directory. */
export function canonicalKey(backlogDir: string): string {
  try {
    return realpathSync(backlogDir);
  } catch {
    return path.resolve(backlogDir);
  }
}

/**
 * Resolves a folder to its repository: a linked worktree answers with the main checkout, so every
 * worktree of a project is the same project. A folder that is not in a git repository falls back
 * to itself, or to a `.loomwork/` inside it.
 */
export async function resolvePlace(folder: string): Promise<ResolvedPlace | null> {
  const resolved = path.resolve(folder);
  try {
    const loc = await resolveBacklogLocations(resolved);
    return {
      mainWorktreeDir: loc.mainWorktreeDir,
      backlogDir: isInitializedBacklogDir(loc.backlogDir) ? loc.backlogDir : null,
    };
  } catch {
    // Not a git repository: look at the folder itself
  }
  if (isInitializedBacklogDir(resolved)) {
    return { mainWorktreeDir: path.dirname(resolved), backlogDir: resolved };
  }
  const nested = path.join(resolved, LOOMWORK_DIR);
  if (isInitializedBacklogDir(nested)) {
    return { mainWorktreeDir: resolved, backlogDir: nested };
  }
  return null;
}

/**
 * Resolves the path of the `loomworkPath` setting: a `.loomwork/` folder, a repository root or
 * any folder of a repository.
 */
export async function resolvePinnedPath(candidate: string): Promise<ResolvedPlace | null> {
  const resolved = path.resolve(candidate);
  if (isInitializedBacklogDir(resolved)) {
    return { mainWorktreeDir: path.dirname(resolved), backlogDir: resolved };
  }
  const nested = path.join(resolved, LOOMWORK_DIR);
  if (isInitializedBacklogDir(nested)) {
    return { mainWorktreeDir: resolved, backlogDir: nested };
  }
  const place = await resolvePlace(resolved);
  return place?.backlogDir ? place : null;
}
