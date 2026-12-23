import type { MigrationResult } from '@loomwork/core';

export interface AgentChange {
  readonly path: string;
  readonly kind: 'created' | 'updated' | 'removed';
  /** A unified diff for updated files. */
  readonly diff: string | null;
}

export interface PluginChange {
  /** The installed version, or null when Orca does not report one. */
  readonly from: string | null;
  readonly to: string;
}

export interface UpgradePlan {
  /** Pending backlog migrations. */
  readonly migrations: readonly MigrationResult[];
  readonly agents: readonly AgentChange[];
  /** Existing files without the generated header: never touched. */
  readonly conflicts: readonly string[];
  /** Why the agent files could not be planned yet (the backlog needs migrating first). */
  readonly agentsNote: string | null;
  readonly plugin: PluginChange | null;
  readonly upToDate: boolean;
}
