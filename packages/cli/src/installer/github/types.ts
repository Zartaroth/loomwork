/** The part of `sync --init`'s result the installer reports. */
export interface SyncInitSummary {
  readonly owner: string;
  readonly repo: string;
  readonly projectTitle: string;
  readonly projectNumber: number | null;
}

/** What the installer needs from GitHub; the real one wraps `gh` and `runGithubSyncInit`. */
export interface GithubPort {
  /** Runs `gh auth refresh -s project` with the terminal attached. True when it succeeded. */
  refreshScope(): Promise<boolean>;
  /** `sync --init`: creates the Project, fields, labels, milestones and epic issues. */
  syncInit(): Promise<SyncInitSummary>;
}

export interface GithubSetup {
  readonly status: 'skipped' | 'unavailable' | 'needs-scope' | 'ready' | 'initialized' | 'failed';
  readonly projectUrl: string | null;
  readonly reason?: string;
}
