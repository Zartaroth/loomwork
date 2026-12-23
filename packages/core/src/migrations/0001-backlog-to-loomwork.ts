import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  BacklogConfigV1Schema,
  BacklogError,
  LanguageSchema,
  parseLegacyBacklogConfig,
  serializeBacklogConfig,
  type BacklogConfigV1,
  type LegacyAgentName,
  type LegacyBacklogConfig,
  type RosterConfig,
} from '../domain/index.ts';
import {
  LEGACY_BACKLOG_BRANCH,
  LEGACY_BACKLOG_DIR,
  LEGACY_CONFIG_FILE,
  LOOMWORK_BRANCH,
  LOOMWORK_CONFIG_FILE,
  LOOMWORK_DIR,
  formatBacklogCommitMessage,
  listGitWorktrees,
  withBacklogLock,
} from '../infra/index.ts';
import {
  buildConfigDiff,
  emptyMigrationResult,
  ensureRequiredGitignore,
  isTrackedInGit,
  migrationHasOriginRemote,
  migrationRefExists,
  migrationRemoteBranchExists,
  resolvePushSkipReason,
  runMigrationGit,
} from './helpers.ts';
import { rollbackMigration0001, type Migration0001Undo } from './0001-rollback.ts';
import type { BacklogMigration, MigrationContext, MigrationResult } from './types.ts';

/**
 * Converts the historical `fields.agents` list into the v1 `roster` of `loomwork.yaml`.
 */
export function mapAgentsToRoster(agents: readonly LegacyAgentName[]): RosterConfig {
  const has = new Set(agents);
  return {
    orchestrator: has.has('opus')
      ? { tool: 'claude', model: 'claude-opus-5-5' }
      : { tool: 'manual' },
    builder: has.has('agy')
      ? { tool: 'antigravity', model: 'gemini-4-hydrogen-high' }
      : { tool: 'manual' },
    solver: has.has('sonnet')
      ? { tool: 'claude', model: 'claude-sonnet-5-5', effort: 'medium' }
      : { tool: 'manual' },
    runner: has.has('haiku')
      ? { tool: 'claude', model: 'claude-haiku-5-5', effort: 'low' }
      : { tool: 'manual' },
  };
}

/**
 * Transforms a legacy `backlog.yaml` into a validated `loomwork.yaml` v1.
 */
export function convertLegacyConfigToLoomwork(
  legacy: LegacyBacklogConfig,
  language = 'en',
): BacklogConfigV1 {
  const validatedLanguage = LanguageSchema.parse(language);
  const candidate: BacklogConfigV1 = {
    schemaVersion: 1,
    project: {
      name: legacy.project.name,
      ticketPrefix: legacy.project.ticketPrefix,
      language: validatedLanguage,
    },
    phases: legacy.phases.map((p) => ({ ...p })),
    statuses: legacy.statuses.map((s) => ({ ...s })),
    fields: {
      types: [...legacy.fields.types],
      areas: [...legacy.fields.areas],
      agents: [...legacy.fields.agents],
      sizes: [...legacy.fields.sizes],
      priorities: [...legacy.fields.priorities],
    },
    roles: { ...legacy.roles },
    roster: mapAgentsToRoster(legacy.fields.agents),
    github: {
      owner: legacy.github.owner,
      repo: legacy.github.repo,
      projectNumber: legacy.github.projectNumber,
      projectId: legacy.github.projectId,
      fieldIds: { ...legacy.github.fieldIds },
    },
    orca: {},
  };
  return BacklogConfigV1Schema.parse(candidate);
}

/** What the plan says will happen to the pushed `loomwork` branch and to `origin/backlog`. */
function describeRemotePlan(pushSkipReason: string | null, deleteLegacyRemote: boolean): string {
  if (pushSkipReason) {
    return deleteLegacyRemote
      ? `Skip push of "${LOOMWORK_BRANCH}" and the deletion of origin/${LEGACY_BACKLOG_BRANCH} (${pushSkipReason})`
      : `Skip push of "${LOOMWORK_BRANCH}" (${pushSkipReason}); origin/${LEGACY_BACKLOG_BRANCH} is left untouched`;
  }
  return deleteLegacyRemote
    ? `Push "${LOOMWORK_BRANCH}" to origin, then delete origin/${LEGACY_BACKLOG_BRANCH} only if the push succeeds (--delete-legacy-remote)`
    : `Push "${LOOMWORK_BRANCH}" to origin and keep origin/${LEGACY_BACKLOG_BRANCH} as an archive (pass --delete-legacy-remote to delete it)`;
}

/** Deletes `origin/backlog` (and its local tracking ref). Returns whether the remote branch existed. */
async function deleteLegacyRemoteBranch(mainWorktreeDir: string): Promise<boolean> {
  let deleted = false;
  if (await migrationRemoteBranchExists(mainWorktreeDir, LEGACY_BACKLOG_BRANCH)) {
    await runMigrationGit(mainWorktreeDir, ['push', 'origin', '--delete', LEGACY_BACKLOG_BRANCH]);
    deleted = true;
  }
  if (await migrationRefExists(mainWorktreeDir, `refs/remotes/origin/${LEGACY_BACKLOG_BRANCH}`)) {
    await runMigrationGit(mainWorktreeDir, [
      'update-ref',
      '-d',
      `refs/remotes/origin/${LEGACY_BACKLOG_BRANCH}`,
    ]).catch(() => '');
  }
  return deleted;
}

/** Puts the legacy layout back and builds the error that reports the failure. */
async function explainFailure(undo: Migration0001Undo, error: unknown): Promise<BacklogError> {
  const reason = error instanceof Error ? error.message : String(error);
  const failures = await rollbackMigration0001(undo);
  if (failures.length === 0) {
    return new BacklogError(
      'GIT_ERROR',
      `Migration 0001 failed and was rolled back: the "${LEGACY_BACKLOG_BRANCH}" branch, the "${LEGACY_BACKLOG_DIR}/" worktree and the index are as before. Cause: ${reason}`,
    );
  }
  return new BacklogError(
    'GIT_ERROR',
    `Migration 0001 failed (${reason}) and the rollback was incomplete: ${failures.join('; ')}. Restore by hand: branch "${LEGACY_BACKLOG_BRANCH}", worktree "${LEGACY_BACKLOG_DIR}/".`,
  );
}

export const migration0001BacklogToLoomwork: BacklogMigration = {
  id: '0001-backlog-to-loomwork',
  description:
    'Migrate branch backlog/.backlog/backlog.yaml to loomwork/.loomwork/loomwork.yaml (v1)',

  async run(ctx: MigrationContext): Promise<MigrationResult> {
    const { mainWorktreeDir } = ctx;
    const worktrees = await listGitWorktrees(mainWorktreeDir);
    const legacyWorktree = worktrees.find(
      (w) => w.branch === `refs/heads/${LEGACY_BACKLOG_BRANCH}`,
    );
    const loomworkWorktree = worktrees.find((w) => w.branch === `refs/heads/${LOOMWORK_BRANCH}`);

    const legacyBranchExists = await migrationRefExists(
      mainWorktreeDir,
      `refs/heads/${LEGACY_BACKLOG_BRANCH}`,
    );
    const loomworkBranchExists = await migrationRefExists(
      mainWorktreeDir,
      `refs/heads/${LOOMWORK_BRANCH}`,
    );

    const defaultLegacyDir = path.join(mainWorktreeDir, LEGACY_BACKLOG_DIR);
    const legacyDir = legacyWorktree ? path.resolve(legacyWorktree.path) : defaultLegacyDir;
    const targetLoomworkDir = loomworkWorktree
      ? path.resolve(loomworkWorktree.path)
      : path.join(mainWorktreeDir, LOOMWORK_DIR);

    if (loomworkBranchExists && !legacyBranchExists && !existsSync(legacyDir)) {
      return emptyMigrationResult(this.id, this.description);
    }

    const legacyConfigPath = path.join(legacyDir, LEGACY_CONFIG_FILE);
    const hasLegacyWorktreeConfig = existsSync(legacyConfigPath);
    if (!legacyBranchExists && !hasLegacyWorktreeConfig) {
      return emptyMigrationResult(this.id, this.description);
    }

    if (loomworkBranchExists) {
      throw new BacklogError(
        'GIT_ERROR',
        `Cannot migrate automatically: both "${LEGACY_BACKLOG_BRANCH}" and "${LOOMWORK_BRANCH}" exist.`,
      );
    }

    const legacyRaw = hasLegacyWorktreeConfig
      ? await fs.readFile(legacyConfigPath, 'utf8')
      : await runMigrationGit(mainWorktreeDir, [
          'show',
          `${LEGACY_BACKLOG_BRANCH}:${LEGACY_CONFIG_FILE}`,
        ]);

    const legacyConfig = parseLegacyBacklogConfig(legacyRaw);
    const nextConfig = convertLegacyConfigToLoomwork(legacyConfig, ctx.language ?? 'en');
    const nextRaw = serializeBacklogConfig(nextConfig);
    const diff = buildConfigDiff(
      `a/${LEGACY_CONFIG_FILE}`,
      legacyRaw,
      `b/${LOOMWORK_CONFIG_FILE}`,
      nextRaw,
    );

    const hasOrigin = await migrationHasOriginRemote(mainWorktreeDir);
    const pushSkipReason = resolvePushSkipReason(ctx, hasOrigin);

    const plan: string[] = [
      `Rename local branch "${LEGACY_BACKLOG_BRANCH}" → "${LOOMWORK_BRANCH}" keeping the history`,
      `Move worktree "${LEGACY_BACKLOG_DIR}/" → "${LOOMWORK_DIR}/"`,
      `Convert "${LEGACY_CONFIG_FILE}" → "${LOOMWORK_CONFIG_FILE}" (schemaVersion 1, language "${nextConfig.project.language}", mapped roster) in a single commit`,
      describeRemotePlan(pushSkipReason, ctx.deleteLegacyRemote === true),
    ];

    if (ctx.dryRun) {
      return {
        ...emptyMigrationResult(this.id, this.description),
        plan,
        diff,
        pushSkippedReason: pushSkipReason,
      };
    }

    const undo: Migration0001Undo = {
      mainWorktreeDir,
      legacyBranch: LEGACY_BACKLOG_BRANCH,
      loomworkBranch: LOOMWORK_BRANCH,
      originalHead: legacyBranchExists
        ? (
            await runMigrationGit(mainWorktreeDir, [
              'rev-parse',
              `refs/heads/${LEGACY_BACKLOG_BRANCH}`,
            ])
          ).trim()
        : null,
      branchRenamed: false,
      worktreeMoved: null,
      worktreeAdded: null,
      worktreeDir: legacyWorktree ? path.resolve(legacyWorktree.path) : null,
    };

    let commitSha: string | null = null;
    let pushedRemote = false;
    let deletedLegacyRemote = false;
    try {
      if (legacyBranchExists) {
        await runMigrationGit(mainWorktreeDir, [
          'branch',
          '-m',
          LEGACY_BACKLOG_BRANCH,
          LOOMWORK_BRANCH,
        ]);
        undo.branchRenamed = true;
      }

      if (legacyWorktree) {
        if (path.resolve(legacyWorktree.path) !== path.resolve(targetLoomworkDir)) {
          await runMigrationGit(mainWorktreeDir, [
            'worktree',
            'move',
            legacyWorktree.path,
            targetLoomworkDir,
          ]);
          undo.worktreeMoved = { from: legacyWorktree.path, to: targetLoomworkDir };
          undo.worktreeDir = targetLoomworkDir;
        }
      } else if (legacyBranchExists) {
        await runMigrationGit(mainWorktreeDir, [
          'worktree',
          'add',
          targetLoomworkDir,
          LOOMWORK_BRANCH,
        ]);
        undo.worktreeAdded = targetLoomworkDir;
        undo.worktreeDir = targetLoomworkDir;
      }

      await withBacklogLock(
        targetLoomworkDir,
        async () => {
          await fs.writeFile(path.join(targetLoomworkDir, LOOMWORK_CONFIG_FILE), nextRaw, 'utf8');
          const oldConfigInTarget = path.join(targetLoomworkDir, LEGACY_CONFIG_FILE);
          if (existsSync(oldConfigInTarget)) {
            await fs.rm(oldConfigInTarget, { force: true });
          }
          await ensureRequiredGitignore(targetLoomworkDir);

          const pathsToStage = [LOOMWORK_CONFIG_FILE, '.gitignore'];
          if (await isTrackedInGit(targetLoomworkDir, LEGACY_CONFIG_FILE)) {
            pathsToStage.push(LEGACY_CONFIG_FILE);
          }

          await runMigrationGit(targetLoomworkDir, ['add', '-A', '--', ...pathsToStage]);
          const msg = formatBacklogCommitMessage(
            `migrar ${LEGACY_CONFIG_FILE} a ${LOOMWORK_CONFIG_FILE} (v1)`,
          );
          await runMigrationGit(targetLoomworkDir, ['commit', '-m', msg]);
          commitSha = (await runMigrationGit(targetLoomworkDir, ['rev-parse', 'HEAD'])).trim();
        },
        { ...ctx.lockOptions, owner: 'migrate' },
      );

      if (!pushSkipReason) {
        await runMigrationGit(targetLoomworkDir, ['push', '-u', 'origin', LOOMWORK_BRANCH]);
        pushedRemote = true;
      }
    } catch (error) {
      throw await explainFailure(undo, error);
    }

    if (pushedRemote && ctx.deleteLegacyRemote) {
      deletedLegacyRemote = await deleteLegacyRemoteBranch(mainWorktreeDir);
    }

    return {
      id: this.id,
      description: this.description,
      applied: true,
      plan,
      diff,
      commitSha,
      pushSkippedReason: pushSkipReason,
      pushedRemote,
      deletedLegacyRemote,
    };
  },
};
