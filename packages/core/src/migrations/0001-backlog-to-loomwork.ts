import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { parseLegacyBacklogConfig, serializeBacklogConfig } from '../domain/codec.ts';
import { BacklogError } from '../domain/errors.ts';
import { BacklogConfigSchema, LanguageSchema } from '../domain/schema.ts';
import type {
  AgentName,
  BacklogConfig,
  LegacyBacklogConfig,
  RosterConfig,
} from '../domain/types.ts';
import { formatBacklogCommitMessage } from '../infra/git.ts';
import { withBacklogLock } from '../infra/lock.ts';
import {
  CURRENT_SCHEMA_VERSION,
  LEGACY_BACKLOG_BRANCH,
  LEGACY_BACKLOG_DIR,
  LEGACY_CONFIG_FILE,
  LOOMWORK_BRANCH,
  LOOMWORK_CONFIG_FILE,
  LOOMWORK_DIR,
} from '../infra/storage-constants.ts';
import { listGitWorktrees } from '../infra/worktree.ts';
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
import type { BacklogMigration, MigrationContext, MigrationResult } from './types.ts';

/**
 * Convierte la lista histórica `fields.agents` al `roster` v1 de `loomwork.yaml`.
 */
export function mapAgentsToRoster(agents: readonly AgentName[]): RosterConfig {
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
 * Transforma un `backlog.yaml` heredado en `loomwork.yaml` v1 validado.
 */
export function convertLegacyConfigToLoomwork(
  legacy: LegacyBacklogConfig,
  language = 'en',
): BacklogConfig {
  const validatedLanguage = LanguageSchema.parse(language);
  const candidate: BacklogConfig = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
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
  return BacklogConfigSchema.parse(candidate);
}

async function maybeUpgradeOlderLoomworkSchema(
  ctx: MigrationContext,
  loomworkDir: string,
  id: string,
  description: string,
): Promise<MigrationResult | null> {
  const loomworkConfigPath = path.join(loomworkDir, LOOMWORK_CONFIG_FILE);
  if (!existsSync(loomworkConfigPath)) {
    return null;
  }
  const raw = await fs.readFile(loomworkConfigPath, 'utf8');
  const parsed = parseYaml(raw) as Record<string, unknown> | null;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  if (parsed.schemaVersion === CURRENT_SCHEMA_VERSION) {
    return emptyMigrationResult(id, description);
  }
  if (typeof parsed.schemaVersion === 'number' && parsed.schemaVersion < CURRENT_SCHEMA_VERSION) {
    const upgraded = BacklogConfigSchema.parse({
      ...parsed,
      schemaVersion: CURRENT_SCHEMA_VERSION,
    });
    const nextRaw = serializeBacklogConfig(upgraded);
    const diff = buildConfigDiff(
      `a/${LOOMWORK_CONFIG_FILE}`,
      raw,
      `b/${LOOMWORK_CONFIG_FILE}`,
      nextRaw,
    );
    const plan = [
      `Actualizar ${LOOMWORK_CONFIG_FILE} de schemaVersion ${String(parsed.schemaVersion)} a ${CURRENT_SCHEMA_VERSION}`,
    ];
    if (ctx.dryRun) {
      return { ...emptyMigrationResult(id, description), plan, diff };
    }
    let commitSha: string | null = null;
    await withBacklogLock(
      loomworkDir,
      async () => {
        await fs.writeFile(loomworkConfigPath, nextRaw, 'utf8');
        await runMigrationGit(loomworkDir, ['add', '--', LOOMWORK_CONFIG_FILE]);
        const msg = formatBacklogCommitMessage(
          `migrar ${LOOMWORK_CONFIG_FILE} a schemaVersion ${CURRENT_SCHEMA_VERSION}`,
        );
        await runMigrationGit(loomworkDir, ['commit', '-m', msg]);
        commitSha = (await runMigrationGit(loomworkDir, ['rev-parse', 'HEAD'])).trim();
      },
      { ...ctx.lockOptions, owner: 'migrate' },
    );
    return {
      ...emptyMigrationResult(id, description),
      applied: true,
      plan,
      diff,
      commitSha,
    };
  }
  return null;
}

export const migration0001BacklogToLoomwork: BacklogMigration = {
  id: '0001-backlog-to-loomwork',
  description: 'Migrar rama backlog/.backlog/backlog.yaml a loomwork/.loomwork/loomwork.yaml (v1)',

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
      const upgraded = await maybeUpgradeOlderLoomworkSchema(
        ctx,
        targetLoomworkDir,
        this.id,
        this.description,
      );
      return upgraded ?? emptyMigrationResult(this.id, this.description);
    }

    const legacyConfigPath = path.join(legacyDir, LEGACY_CONFIG_FILE);
    const hasLegacyWorktreeConfig = existsSync(legacyConfigPath);
    if (!legacyBranchExists && !hasLegacyWorktreeConfig) {
      return emptyMigrationResult(this.id, this.description);
    }

    if (loomworkBranchExists) {
      throw new BacklogError(
        'GIT_ERROR',
        `No se puede migrar automáticamente: existen tanto "${LEGACY_BACKLOG_BRANCH}" como "${LOOMWORK_BRANCH}".`,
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
      `Renombrar rama local "${LEGACY_BACKLOG_BRANCH}" → "${LOOMWORK_BRANCH}" conservando el historial`,
      `Mover worktree "${LEGACY_BACKLOG_DIR}/" → "${LOOMWORK_DIR}/"`,
      `Convertir "${LEGACY_CONFIG_FILE}" → "${LOOMWORK_CONFIG_FILE}" (schemaVersion 1, idioma "${nextConfig.project.language}", roster mapeado) en un único commit`,
      pushSkipReason
        ? `Omitir push de "${LOOMWORK_BRANCH}" y borrado remoto de "${LEGACY_BACKLOG_BRANCH}" (${pushSkipReason})`
        : `Hacer push de "${LOOMWORK_BRANCH}" a origin y borrar origin/${LEGACY_BACKLOG_BRANCH} solo si el push tiene éxito`,
    ];

    if (ctx.dryRun) {
      return {
        ...emptyMigrationResult(this.id, this.description),
        plan,
        diff,
        pushSkippedReason: pushSkipReason,
      };
    }

    if (legacyBranchExists) {
      await runMigrationGit(mainWorktreeDir, [
        'branch',
        '-m',
        LEGACY_BACKLOG_BRANCH,
        LOOMWORK_BRANCH,
      ]);
    }

    if (legacyWorktree) {
      if (path.resolve(legacyWorktree.path) !== path.resolve(targetLoomworkDir)) {
        await runMigrationGit(mainWorktreeDir, [
          'worktree',
          'move',
          legacyWorktree.path,
          targetLoomworkDir,
        ]);
      }
    } else if (legacyBranchExists) {
      await runMigrationGit(mainWorktreeDir, [
        'worktree',
        'add',
        targetLoomworkDir,
        LOOMWORK_BRANCH,
      ]);
    }

    let commitSha: string | null = null;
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

    let pushedRemote = false;
    let deletedLegacyRemote = false;
    if (!pushSkipReason) {
      await runMigrationGit(targetLoomworkDir, ['push', '-u', 'origin', LOOMWORK_BRANCH]);
      pushedRemote = true;
      if (await migrationRemoteBranchExists(mainWorktreeDir, LEGACY_BACKLOG_BRANCH)) {
        await runMigrationGit(mainWorktreeDir, [
          'push',
          'origin',
          '--delete',
          LEGACY_BACKLOG_BRANCH,
        ]);
        deletedLegacyRemote = true;
      }
      if (
        await migrationRefExists(mainWorktreeDir, `refs/remotes/origin/${LEGACY_BACKLOG_BRANCH}`)
      ) {
        await runMigrationGit(mainWorktreeDir, [
          'update-ref',
          '-d',
          `refs/remotes/origin/${LEGACY_BACKLOG_BRANCH}`,
        ]).catch(() => '');
      }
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
