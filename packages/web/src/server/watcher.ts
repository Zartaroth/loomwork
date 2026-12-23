import { existsSync, watch, type FSWatcher } from 'node:fs';
import path from 'node:path';

const IGNORED_NAMES = new Set([
  '.lock',
  '.push-pending',
  '.sync.lock',
  '.sync-requested',
  'runs',
  'tablero.fivoldboard',
  'board.loomwork',
]);

/**
 * Watches `.loomwork/`, `.loomwork/tickets/`, and `.loomwork/epics/` with debounced notifications.
 */
export class BacklogDirectoryWatcher {
  private watchedDir: string | null = null;
  private watchers: FSWatcher[] = [];
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly debounceMs: number;
  private readonly onChanged: () => void;

  constructor(onChanged: () => void, debounceMs = 150) {
    this.onChanged = onChanged;
    this.debounceMs = debounceMs;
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
      if (name && (IGNORED_NAMES.has(name) || name.startsWith('.git'))) {
        return;
      }
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
      }
      this.debounceTimer = setTimeout(() => {
        this.debounceTimer = null;
        this.onChanged();
      }, this.debounceMs);
    };

    this.watchDir(backlogDir, scheduleRefresh);
    this.watchDir(path.join(backlogDir, 'tickets'), scheduleRefresh);
    this.watchDir(path.join(backlogDir, 'epics'), scheduleRefresh);
  }

  dispose(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.closeWatchers();
    this.watchedDir = null;
  }

  private watchDir(
    dirPath: string,
    listener: (eventType: string, filename: string | Buffer | null) => void,
  ): void {
    if (!existsSync(dirPath)) {
      return;
    }
    try {
      this.watchers.push(watch(dirPath, { persistent: false }, listener));
    } catch {
      // Ignore platforms or temporary paths where fs.watch is unavailable
    }
  }

  private closeWatchers(): void {
    for (const watcher of this.watchers) {
      try {
        watcher.close();
      } catch {
        // Ignore close errors
      }
    }
    this.watchers = [];
  }
}
