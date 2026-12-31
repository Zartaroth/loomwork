import { BacklogDirectoryWatcher } from '../location.ts';
import type { ProjectLocation } from './registry.ts';

interface Watched {
  location: ProjectLocation;
  watcher: BacklogDirectoryWatcher;
  suppressUntil: number;
}

/**
 * One file watcher per project that a surface shows, so a change in project A refreshes A and
 * never B. All of them close on dispose.
 */
export class ProjectWatchers {
  private readonly watched = new Map<string, Watched>();
  private readonly onChanged: (location: ProjectLocation) => void;

  constructor(onChanged: (location: ProjectLocation) => void) {
    this.onChanged = onChanged;
  }

  ensure(location: ProjectLocation): void {
    const existing = this.watched.get(location.key);
    if (existing) {
      existing.location = location;
      return;
    }
    const entry: Watched = {
      location,
      suppressUntil: 0,
      watcher: new BacklogDirectoryWatcher(() => {
        if (Date.now() >= entry.suppressUntil) {
          this.onChanged(entry.location);
        }
      }),
    };
    entry.watcher.updateTarget(location.backlogDir);
    this.watched.set(location.key, entry);
  }

  /** Ignores the changes the plugin itself is about to make in one project. */
  suppress(key: string, ms: number): void {
    const entry = this.watched.get(key);
    if (entry) {
      entry.suppressUntil = Date.now() + ms;
    }
  }

  locations(): ProjectLocation[] {
    return [...this.watched.values()].map((entry) => entry.location);
  }

  get size(): number {
    return this.watched.size;
  }

  dispose(): void {
    for (const entry of this.watched.values()) {
      entry.watcher.dispose();
    }
    this.watched.clear();
  }
}
