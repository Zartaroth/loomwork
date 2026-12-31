import { existsSync, watch, type FSWatcher } from 'node:fs';
import path from 'node:path';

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
          name === 'board.loomwork' ||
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
