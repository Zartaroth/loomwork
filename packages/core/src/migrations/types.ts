import type { LockOptions } from '../infra/index.ts';

export interface MigrationContext {
  mainWorktreeDir: string;
  env: NodeJS.ProcessEnv;
  dryRun: boolean;
  disablePush: boolean;
  language?: string;
  lockOptions?: LockOptions;
}

export interface MigrationResult {
  id: string;
  description: string;
  applied: boolean;
  plan: string[];
  diff: string | null;
  commitSha: string | null;
  pushSkippedReason: string | null;
  pushedRemote: boolean;
  deletedLegacyRemote: boolean;
}

export interface BacklogMigration {
  readonly id: string;
  readonly description: string;
  run(ctx: MigrationContext): Promise<MigrationResult>;
}

export interface MigrateOptions {
  dryRun?: boolean;
  language?: string;
}

export interface MigrateSummary {
  dryRun: boolean;
  changed: boolean;
  backlogDir: string;
  results: MigrationResult[];
}
