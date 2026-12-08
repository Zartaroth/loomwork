import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { BacklogError, parseBacklogConfig, serializeBacklogConfig } from '../domain/index.ts';
import {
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
  migrationHasOriginRemote,
  resolvePushSkipReason,
  runMigrationGit,
} from './helpers.ts';
import type { BacklogMigration, MigrationContext, MigrationResult } from './types.ts';

export const LEGACY_GITHUB_FIELD_KEYS: Readonly<Record<string, string>> = {
  estado: 'state',
  fase: 'phase',
  agente: 'role',
  tamano: 'size',
  prioridad: 'priority',
  areas: 'areas',
};

const CANONICAL_FIELD_KEY_ORDER = [
  'state',
  'phase',
  'role',
  'size',
  'priority',
  'areas',
  'epic',
] as const;

export function migrateGithubFieldIds(fieldIds: Readonly<Record<string, string>>): {
  nextFieldIds: Record<string, string>;
  renames: string[];
  changed: boolean;
} {
  const mapped: Record<string, string> = {};
  const renames: string[] = [];
  let changed = false;

  // Preserve already-English keys first so legacy keys never overwrite them.
  for (const [key, value] of Object.entries(fieldIds)) {
    if (!(key in LEGACY_GITHUB_FIELD_KEYS) || key === 'areas') {
      mapped[key] = value;
    }
  }

  for (const [key, value] of Object.entries(fieldIds)) {
    const targetKey = LEGACY_GITHUB_FIELD_KEYS[key];
    if (!targetKey || key === targetKey) {
      continue;
    }
    changed = true;
    renames.push(`${key} → ${targetKey}`);
    if (!(targetKey in mapped)) {
      mapped[targetKey] = value;
    }
  }

  if (!changed) {
    return { nextFieldIds: { ...fieldIds }, renames: [], changed: false };
  }

  const nextFieldIds: Record<string, string> = {};
  for (const orderedKey of CANONICAL_FIELD_KEY_ORDER) {
    const val = mapped[orderedKey];
    if (val !== undefined) {
      nextFieldIds[orderedKey] = val;
    }
  }
  for (const [key, val] of Object.entries(mapped)) {
    if (!(key in nextFieldIds)) {
      nextFieldIds[key] = val;
    }
  }

  return { nextFieldIds, renames, changed: true };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractStringRecord(raw: unknown): Record<string, string> | null {
  if (!isRecord(raw)) return null;
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val === 'string') {
      result[key] = val;
    }
  }
  return result;
}

export const migration0005EnglishGithubFields: BacklogMigration = {
  id: '0005-english-github-fields',
  description: 'Rename github.fieldIds keys to English (state, phase, role, size, priority, areas)',

  async run(ctx: MigrationContext): Promise<MigrationResult> {
    const { mainWorktreeDir } = ctx;
    const worktrees = await listGitWorktrees(mainWorktreeDir);
    const loomworkWorktree = worktrees.find((w) => w.branch === `refs/heads/${LOOMWORK_BRANCH}`);
    const loomworkDir = loomworkWorktree
      ? path.resolve(loomworkWorktree.path)
      : path.join(mainWorktreeDir, LOOMWORK_DIR);

    const loomworkConfigPath = path.join(loomworkDir, LOOMWORK_CONFIG_FILE);
    if (!existsSync(loomworkConfigPath)) {
      return emptyMigrationResult(this.id, this.description);
    }

    const rawConfig = await fs.readFile(loomworkConfigPath, 'utf8');
    let parsedRaw: unknown;
    try {
      parsedRaw = parseYaml(rawConfig);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new BacklogError(
        'INVALID_CONFIG',
        `Invalid YAML in ${LOOMWORK_CONFIG_FILE}: ${detail}`,
      );
    }

    if (!isRecord(parsedRaw)) {
      throw new BacklogError('INVALID_CONFIG', `Invalid format in ${LOOMWORK_CONFIG_FILE}.`);
    }

    const rawGithub = isRecord(parsedRaw.github) ? parsedRaw.github : null;
    const rawFieldIds = rawGithub ? extractStringRecord(rawGithub.fieldIds) : null;
    if (!rawFieldIds) {
      return emptyMigrationResult(this.id, this.description);
    }

    const { nextFieldIds, renames, changed } = migrateGithubFieldIds(rawFieldIds);
    if (!changed) {
      return emptyMigrationResult(this.id, this.description);
    }

    const schemaVersion = typeof parsedRaw.schemaVersion === 'number' ? parsedRaw.schemaVersion : 0;
    let nextConfigRaw: string;
    if (ctx.dryRun && schemaVersion < 4) {
      const cloned = structuredClone(parsedRaw);
      if (isRecord(cloned.github)) {
        cloned.github.fieldIds = nextFieldIds;
      }
      nextConfigRaw = `${stringifyYaml(cloned, { lineWidth: 0, sortMapEntries: false }).trimEnd()}\n`;
    } else {
      const currentConfig = parseBacklogConfig(rawConfig);
      nextConfigRaw = serializeBacklogConfig({
        ...currentConfig,
        github: {
          ...currentConfig.github,
          fieldIds: nextFieldIds,
        },
      });
    }

    const diff = buildConfigDiff(
      `a/${LOOMWORK_CONFIG_FILE}`,
      rawConfig,
      `b/${LOOMWORK_CONFIG_FILE}`,
      nextConfigRaw,
    );

    const hasOrigin = await migrationHasOriginRemote(mainWorktreeDir);
    const pushSkipReason = resolvePushSkipReason(ctx, hasOrigin);

    const plan: string[] = [
      `Rename github.fieldIds keys in ${LOOMWORK_CONFIG_FILE}: ${renames.join(', ')}`,
      pushSkipReason
        ? `Skip push of "${LOOMWORK_BRANCH}" (${pushSkipReason})`
        : `Push "${LOOMWORK_BRANCH}" to origin`,
    ];

    if (ctx.dryRun) {
      return {
        ...emptyMigrationResult(this.id, this.description),
        plan,
        diff,
        pushSkippedReason: pushSkipReason,
      };
    }

    let commitSha: string | null = null;
    await withBacklogLock(
      loomworkDir,
      async () => {
        await fs.writeFile(loomworkConfigPath, nextConfigRaw, 'utf8');
        await runMigrationGit(loomworkDir, ['add', '--', LOOMWORK_CONFIG_FILE]);
        const msg = formatBacklogCommitMessage('migrate github.fieldIds keys to English');
        await runMigrationGit(loomworkDir, ['commit', '-m', msg]);
        commitSha = (await runMigrationGit(loomworkDir, ['rev-parse', 'HEAD'])).trim();
      },
      { ...ctx.lockOptions, owner: 'migrate' },
    );

    let pushedRemote = false;
    if (!pushSkipReason) {
      await runMigrationGit(loomworkDir, ['push', '-u', 'origin', LOOMWORK_BRANCH]);
      pushedRemote = true;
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
      deletedLegacyRemote: false,
    };
  },
};
