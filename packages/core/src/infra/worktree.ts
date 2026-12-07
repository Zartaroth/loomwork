import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { BacklogError } from '../domain/errors.ts';
import {
  LEGACY_BACKLOG_DIR,
  LEGACY_CONFIG_FILE,
  LOOMWORK_BRANCH,
  LOOMWORK_CONFIG_FILE,
  LOOMWORK_DIR,
} from './storage-constants.ts';

const execFileAsync = promisify(execFile);

export interface WorktreeEntry {
  path: string;
  head?: string;
  branch?: string;
  bare?: boolean;
}

export interface BacklogLocations {
  /** Raíz del checkout principal del repositorio (el primero de `git worktree list`). */
  mainWorktreeDir: string;
  /** Ruta absoluta del directorio `.backlog/` en el checkout principal. */
  backlogDir: string;
  /** Ruta absoluta de la raíz del worktree actual desde donde se invocó. */
  currentWorktreeDir: string;
}

/**
 * Parsea la salida de `git worktree list --porcelain`.
 */
export function parseWorktreeListPorcelain(output: string): WorktreeEntry[] {
  const entries: WorktreeEntry[] = [];
  let current: WorktreeEntry | null = null;

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0) {
      if (current) {
        entries.push(current);
        current = null;
      }
      continue;
    }
    if (line.startsWith('worktree ')) {
      if (current) {
        entries.push(current);
      }
      current = { path: line.slice('worktree '.length) };
    } else if (current) {
      if (line.startsWith('HEAD ')) {
        current.head = line.slice('HEAD '.length);
      } else if (line.startsWith('branch ')) {
        current.branch = line.slice('branch '.length);
      } else if (line === 'bare') {
        current.bare = true;
      }
    }
  }
  if (current) {
    entries.push(current);
  }

  return entries;
}

/**
 * Lista los worktrees de git a partir de `cwd`.
 */
export async function listGitWorktrees(cwd: string): Promise<WorktreeEntry[]> {
  try {
    const { stdout } = await execFileAsync('git', ['worktree', 'list', '--porcelain'], {
      cwd,
      encoding: 'utf8',
    });
    return parseWorktreeListPorcelain(stdout);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError(
      'WORKTREE_NOT_FOUND',
      `No se pudo localizar el repositorio git desde "${cwd}": ${detail}`,
    );
  }
}

/**
 * Localiza el worktree principal y el directorio `.backlog/` desde cualquier worktree o subcarpeta.
 */
export async function resolveBacklogLocations(cwd: string): Promise<BacklogLocations> {
  const resolvedCwd = path.resolve(cwd);
  let currentTopLevel: string;
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--show-toplevel'], {
      cwd: resolvedCwd,
      encoding: 'utf8',
    });
    currentTopLevel = path.resolve(stdout.trim());
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError(
      'WORKTREE_NOT_FOUND',
      `La ruta "${resolvedCwd}" no pertenece a un repositorio git: ${detail}`,
    );
  }

  const worktrees = await listGitWorktrees(currentTopLevel);
  const main = worktrees.find((entry) => !entry.bare) ?? worktrees[0];
  if (!main) {
    throw new BacklogError(
      'WORKTREE_NOT_FOUND',
      'git worktree list --porcelain no devolvió ningún worktree principal.',
    );
  }

  const mainWorktreeDir = path.resolve(main.path);
  const loomworkWorktree = worktrees.find(
    (entry) => entry.branch === `refs/heads/${LOOMWORK_BRANCH}`,
  );
  const backlogDir = loomworkWorktree
    ? path.resolve(loomworkWorktree.path)
    : path.join(mainWorktreeDir, LOOMWORK_DIR);

  return {
    mainWorktreeDir,
    backlogDir,
    currentWorktreeDir: currentTopLevel,
  };
}

/**
 * Verifica que `.loomwork/` existe y está inicializado.
 * Si detecta un almacenamiento antiguo `.backlog/backlog.yaml`, indica ejecutar `migrate`.
 */
export function assertBacklogInitialized(backlogDir: string, mainWorktreeDir?: string): void {
  const configPath = path.join(backlogDir, LOOMWORK_CONFIG_FILE);
  if (existsSync(backlogDir) && existsSync(configPath)) {
    return;
  }

  const legacyInDir = path.join(backlogDir, LEGACY_CONFIG_FILE);
  const baseMainDir = mainWorktreeDir ?? path.dirname(backlogDir);
  const legacyInMain = path.join(baseMainDir, LEGACY_BACKLOG_DIR, LEGACY_CONFIG_FILE);

  if (existsSync(legacyInDir) || existsSync(legacyInMain)) {
    throw new BacklogError(
      'MIGRATION_REQUIRED',
      `Se encontró un backlog antiguo en "${LEGACY_BACKLOG_DIR}/${LEGACY_CONFIG_FILE}". Ejecuta "pnpm lw migrate" para migrarlo a "${LOOMWORK_DIR}/${LOOMWORK_CONFIG_FILE}".`,
    );
  }

  throw new BacklogError(
    'NOT_INITIALIZED',
    `El backlog no está inicializado en "${backlogDir}". Ejecuta "pnpm lw init" primero.`,
  );
}
