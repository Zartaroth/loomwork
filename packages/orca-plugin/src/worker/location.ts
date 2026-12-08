import { existsSync, watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import {
  LOOMWORK_CONFIG_FILE,
  LOOMWORK_DIR,
  resolveBacklogLocations,
} from '../../vendor/backlog-core.mjs';
import type { OrcaWorkerApi, WorkspaceContext, WorkspaceListItem } from '../types/orca-api.ts';

export interface ResolvedBacklogLocation {
  backlogDir: string | null;
  mainWorktreeDir: string | null;
  source: 'setting' | 'workspace' | 'none';
  errorMessage?: string;
}

function isInitializedBacklogDir(dirPath: string): boolean {
  return existsSync(path.join(dirPath, LOOMWORK_CONFIG_FILE));
}

async function resolveFromCandidatePath(candidatePath: string): Promise<{
  backlogDir: string;
  mainWorktreeDir: string;
} | null> {
  const resolved = path.resolve(candidatePath);
  if (isInitializedBacklogDir(resolved)) {
    return {
      backlogDir: resolved,
      mainWorktreeDir: path.dirname(resolved),
    };
  }
  const nested = path.join(resolved, LOOMWORK_DIR);
  if (isInitializedBacklogDir(nested)) {
    return {
      backlogDir: nested,
      mainWorktreeDir: resolved,
    };
  }
  try {
    const loc = await resolveBacklogLocations(resolved);
    if (isInitializedBacklogDir(loc.backlogDir)) {
      return {
        backlogDir: loc.backlogDir,
        mainWorktreeDir: loc.mainWorktreeDir,
      };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Locates `.loomwork/` from the `backlogPath` setting or from the active Orca workspace.
 */
export async function locateBacklog(
  orca: OrcaWorkerApi,
  focusedContext: WorkspaceContext | null,
  workspaces: readonly WorkspaceListItem[],
): Promise<ResolvedBacklogLocation> {
  let settingPath = '';
  try {
    const raw = await orca.settings.get('backlogPath');
    if (typeof raw === 'string') {
      settingPath = raw.trim();
    }
  } catch {
    settingPath = '';
  }

  if (settingPath.length > 0) {
    const resolved = await resolveFromCandidatePath(settingPath);
    if (resolved) {
      return {
        backlogDir: resolved.backlogDir,
        mainWorktreeDir: resolved.mainWorktreeDir,
        source: 'setting',
      };
    }
    return {
      backlogDir: null,
      mainWorktreeDir: null,
      source: 'setting',
      errorMessage: `No initialized backlog (${LOOMWORK_CONFIG_FILE}) was found at the configured path: "${settingPath}".`,
    };
  }

  const candidateWorkspaces: WorkspaceListItem[] = [];
  if (focusedContext?.workspaceId) {
    const active = workspaces.find((ws) => ws.id === focusedContext.workspaceId);
    if (active) {
      candidateWorkspaces.push(active);
    }
  }
  if (focusedContext?.branch) {
    for (const ws of workspaces) {
      if (ws.branch === focusedContext.branch && !candidateWorkspaces.includes(ws)) {
        candidateWorkspaces.push(ws);
      }
    }
  }
  for (const ws of workspaces) {
    if (ws.hostId === null || ws.hostId === 'local') {
      if (!candidateWorkspaces.includes(ws)) {
        candidateWorkspaces.push(ws);
      }
    }
  }

  for (const ws of candidateWorkspaces) {
    const resolved = await resolveFromCandidatePath(ws.path);
    if (resolved) {
      return {
        backlogDir: resolved.backlogDir,
        mainWorktreeDir: resolved.mainWorktreeDir,
        source: 'workspace',
      };
    }
  }

  return {
    backlogDir: null,
    mainWorktreeDir: null,
    source: 'none',
  };
}

/**
 * Watches `.loomwork/` and `.loomwork/tickets/` to redraw when an external CLI changes something.
 */
export class BacklogDirectoryWatcher {
  private watchedDir: string | null = null;
  private watchers: FSWatcher[] = [];
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onChanged: () => void;

  constructor(onChanged: () => void) {
    this.onChanged = onChanged;
  }

  updateTarget(backlogDir: string | null): void {
    if (this.watchedDir === backlogDir) {
      return;
    }
    this.closeWatchers();
    this.watchedDir = backlogDir;
    if (!backlogDir || !existsSync(backlogDir)) {
      return;
    }

    const scheduleRefresh = (_eventType: string, filename: string | Buffer | null) => {
      const name = typeof filename === 'string' ? filename : filename?.toString('utf8');
      if (
        name &&
        (name === '.lock' ||
          name === '.push-pending' ||
          name === '.sync.lock' ||
          name === '.sync-requested' ||
          name === 'tablero.fivoldboard' ||
          name.startsWith('.git'))
      ) {
        return;
      }
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
      }
      this.debounceTimer = setTimeout(() => {
        this.debounceTimer = null;
        this.onChanged();
      }, 150);
    };

    try {
      this.watchers.push(watch(backlogDir, { persistent: false }, scheduleRefresh));
    } catch {
      // Ignore if the OS does not support watch on the temporary path
    }

    const ticketsDir = path.join(backlogDir, 'tickets');
    if (existsSync(ticketsDir)) {
      try {
        this.watchers.push(watch(ticketsDir, { persistent: false }, scheduleRefresh));
      } catch {
        // Ignore errors from the secondary watcher
      }
    }
  }

  dispose(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.closeWatchers();
    this.watchedDir = null;
  }

  private closeWatchers(): void {
    for (const watcher of this.watchers) {
      try {
        watcher.close();
      } catch {
        // Ignorar
      }
    }
    this.watchers = [];
  }
}
