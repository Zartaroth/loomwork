import path from 'node:path';
import { LOOMWORK_DIR, resolveBacklogLocations, type LockOptions } from '../infra/index.ts';
import { migration0001BacklogToLoomwork } from './0001-backlog-to-loomwork.ts';
import { migration0002EnglishStates } from './0002-english-states.ts';
import { migration0003TicketSections } from './0003-ticket-sections.ts';
import { migration0004GenericRoles } from './0004-generic-roles.ts';
import { migration0005EnglishGithubFields } from './0005-english-github-fields.ts';
import { runMigrationPreflight } from './preflight.ts';
import type { BacklogMigration, MigrateOptions, MigrateSummary, MigrationResult } from './types.ts';

export const REGISTERED_MIGRATIONS: readonly BacklogMigration[] = [
  migration0001BacklogToLoomwork,
  migration0002EnglishStates,
  migration0003TicketSections,
  migration0004GenericRoles,
  migration0005EnglishGithubFields,
];

export async function runMigrations(options: {
  cwd: string;
  mainWorktreeDir?: string;
  env?: NodeJS.ProcessEnv;
  disablePush?: boolean;
  lockOptions?: LockOptions;
  migrate?: MigrateOptions;
  migrations?: readonly BacklogMigration[];
}): Promise<MigrateSummary> {
  const env = options.env ?? process.env;
  const mainWorktreeDir =
    options.mainWorktreeDir ?? (await resolveBacklogLocations(options.cwd)).mainWorktreeDir;
  const dryRun = Boolean(options.migrate?.dryRun);
  const migrations = options.migrations ?? REGISTERED_MIGRATIONS;

  const baseContext = {
    mainWorktreeDir,
    env,
    disablePush: Boolean(options.disablePush),
    deleteLegacyRemote: Boolean(options.migrate?.deleteLegacyRemote),
    language: options.migrate?.language,
    lockOptions: options.lockOptions,
  };

  if (!dryRun) {
    // Plan first (writes nothing); the pre-flight only matters when something would change.
    const planned: MigrationResult[] = [];
    for (const migration of migrations) {
      planned.push(await migration.run({ ...baseContext, dryRun: true }));
    }
    if (planned.some((result) => result.applied || result.plan.length > 0)) {
      await runMigrationPreflight({ mainWorktreeDir, env });
    }
  }

  const results: MigrationResult[] = [];
  for (const migration of migrations) {
    const result = await migration.run({ ...baseContext, dryRun });
    results.push(result);
  }

  return {
    dryRun,
    changed: results.some((r) => r.applied),
    backlogDir: path.join(mainWorktreeDir, LOOMWORK_DIR),
    results,
  };
}
