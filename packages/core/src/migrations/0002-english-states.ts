import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import {
  canonicalizeLegacyFrontmatter,
  normalizeMarkdownBody,
  serializeBacklogConfig,
} from '../domain/codec.ts';
import { BacklogError } from '../domain/errors.ts';
import {
  BacklogConfigV1Schema,
  BacklogConfigV2Schema,
  LanguageSchema,
  TicketFrontmatterV2Schema,
} from '../domain/schema.ts';
import { buildDefaultStatuses, resolveStatusLanguage } from '../domain/status-labels.ts';
import {
  TICKET_STATUSES,
  type BacklogConfigV1,
  type BacklogConfigV2,
  type TicketStatus,
} from '../domain/types.ts';
import { formatBacklogCommitMessage } from '../infra/git.ts';
import { withBacklogLock } from '../infra/lock.ts';
import { listTicketFiles } from '../infra/storage.ts';
import { LOOMWORK_BRANCH, LOOMWORK_CONFIG_FILE, LOOMWORK_DIR } from '../infra/storage-constants.ts';
import { listGitWorktrees } from '../infra/worktree.ts';
import {
  buildConfigDiff,
  emptyMigrationResult,
  migrationHasOriginRemote,
  resolvePushSkipReason,
  runMigrationGit,
} from './helpers.ts';
import type { BacklogMigration, MigrationContext, MigrationResult } from './types.ts';

const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/;
const ENGLISH_STATUS_SET = new Set<string>(TICKET_STATUSES);

/**
 * Map of v1 (Spanish) status identifiers to v2 (English). The keys are data on disk and must stay Spanish.
 */
export const V1_TO_V2_STATUS_MAP: Readonly<Record<string, TicketStatus>> = {
  propuesta: 'proposed',
  backlog: 'backlog',
  listo: 'ready',
  'en-curso': 'in-progress',
  bloqueado: 'blocked',
  'en-revision': 'in-review',
  hecho: 'done',
  descartado: 'discarded',
};

export function mapV1StatusToEnglish(rawStatus: string, context: string): TicketStatus {
  const mapped = V1_TO_V2_STATUS_MAP[rawStatus];
  if (mapped) {
    return mapped;
  }
  if (ENGLISH_STATUS_SET.has(rawStatus)) {
    return rawStatus as TicketStatus;
  }
  throw new BacklogError(
    'INVALID_TICKET',
    `Unknown status "${rawStatus}" in ${context} during the migration to v2.`,
  );
}

interface MigratedTicketChange {
  relativePath: string;
  absolutePath: string;
  nextContent: string;
}

const V2_SCHEMA_VERSION = 2;

export function migrateV1ConfigToV2(
  v1Config: BacklogConfigV1,
  languageOverride?: string,
): BacklogConfigV2 {
  const language = LanguageSchema.parse(languageOverride ?? v1Config.project.language);
  const resolvedStatusLang = resolveStatusLanguage(language);

  return BacklogConfigV2Schema.parse({
    ...v1Config,
    schemaVersion: V2_SCHEMA_VERSION,
    project: {
      ...v1Config.project,
      language,
    },
    statuses: buildDefaultStatuses(resolvedStatusLang),
  });
}

export function migrateV1TicketContent(rawContent: string, relativePath: string): string {
  const normalized = rawContent.replace(/\r\n/g, '\n');
  const match = FRONTMATTER_REGEX.exec(normalized);
  if (!match) {
    throw new BacklogError(
      'INVALID_TICKET',
      `The file ${relativePath} does not contain a YAML frontmatter delimited by "---".`,
    );
  }
  const rawYaml = match[1] ?? '';
  const rawBody = match[2] ?? '';

  let parsed: unknown;
  try {
    parsed = parseYaml(rawYaml);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError(
      'INVALID_TICKET',
      `Invalid YAML in the frontmatter of ${relativePath}: ${detail}`,
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new BacklogError('INVALID_TICKET', `Invalid frontmatter in ${relativePath}.`);
  }

  const record = parsed as Record<string, unknown>;
  const rawStatus = typeof record.status === 'string' ? record.status : '';
  const nextStatus = mapV1StatusToEnglish(rawStatus, `${relativePath}#status`);

  const rawHistory = Array.isArray(record.history) ? record.history : [];
  const nextHistory = rawHistory.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return item;
    }
    const entry = { ...(item as Record<string, unknown>) };
    if (typeof entry.from === 'string') {
      entry.from = mapV1StatusToEnglish(entry.from, `${relativePath}#history[${idx}].from`);
    }
    if (typeof entry.to === 'string') {
      entry.to = mapV1StatusToEnglish(entry.to, `${relativePath}#history[${idx}].to`);
    }
    entry.rules = 'v1';
    return entry;
  });

  const candidateFrontmatter = {
    ...record,
    status: nextStatus,
    history: nextHistory,
  };

  const validated = TicketFrontmatterV2Schema.safeParse(candidateFrontmatter);
  if (!validated.success) {
    const detail = validated.error.issues
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('; ');
    throw new BacklogError(
      'INVALID_TICKET',
      `Invalid ticket after migrating ${relativePath}: ${detail}`,
    );
  }

  const canonicalV2 = {
    ...canonicalizeLegacyFrontmatter(validated.data),
    comments: validated.data.comments.map((c) => ({ at: c.at, by: c.by, text: c.text })),
  };
  const yamlText = stringifyYaml(canonicalV2, {
    lineWidth: 0,
    sortMapEntries: false,
  }).trimEnd();
  const body = normalizeMarkdownBody(rawBody);
  return body.length === 0 ? `---\n${yamlText}\n---\n` : `---\n${yamlText}\n---\n\n${body}`;
}

export const migration0002EnglishStates: BacklogMigration = {
  id: '0002-english-states',
  description:
    'Migrate states to English (planning/plan-review, schemaVersion 2 and labels per language)',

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

    if (!parsedRaw || typeof parsedRaw !== 'object' || Array.isArray(parsedRaw)) {
      throw new BacklogError('INVALID_CONFIG', `Invalid format in ${LOOMWORK_CONFIG_FILE}.`);
    }

    const rawRecord = parsedRaw as Record<string, unknown>;
    if (
      typeof rawRecord.schemaVersion === 'number' &&
      rawRecord.schemaVersion >= V2_SCHEMA_VERSION
    ) {
      return emptyMigrationResult(this.id, this.description);
    }

    const v1Validation = BacklogConfigV1Schema.safeParse(parsedRaw);
    if (!v1Validation.success) {
      const detail = v1Validation.error.issues
        .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
        .join('; ');
      throw new BacklogError(
        'INVALID_CONFIG',
        `Invalid v1 configuration in ${LOOMWORK_CONFIG_FILE}: ${detail}`,
      );
    }

    const v1Config = v1Validation.data;
    const nextConfig = migrateV1ConfigToV2(v1Config, ctx.language);
    const resolvedStatusLang = resolveStatusLanguage(nextConfig.project.language);

    const nextConfigRaw = serializeBacklogConfig(nextConfig);
    const diff = buildConfigDiff(
      `a/${LOOMWORK_CONFIG_FILE}`,
      rawConfig,
      `b/${LOOMWORK_CONFIG_FILE}`,
      nextConfigRaw,
    );

    const ticketFiles = await listTicketFiles(loomworkDir);
    const ticketChanges: MigratedTicketChange[] = [];
    for (const file of ticketFiles) {
      const nextContent = migrateV1TicketContent(file.rawContent, file.relativePath);
      if (nextContent !== file.rawContent) {
        ticketChanges.push({
          relativePath: file.relativePath,
          absolutePath: path.join(loomworkDir, file.relativePath),
          nextContent,
        });
      }
    }

    const hasOrigin = await migrationHasOriginRemote(mainWorktreeDir);
    const pushSkipReason = resolvePushSkipReason(ctx, hasOrigin);

    const plan: string[] = [
      `Update ${LOOMWORK_CONFIG_FILE} from schemaVersion 1 to ${V2_SCHEMA_VERSION} with the 10 English states and labels in "${resolvedStatusLang}"`,
      `Migrate ${ticketChanges.length} ticket(s) to English states, marking previous history entries with rules: v1`,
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
        for (const change of ticketChanges) {
          await fs.writeFile(change.absolutePath, change.nextContent, 'utf8');
        }
        const pathsToStage = [
          LOOMWORK_CONFIG_FILE,
          ...ticketChanges.map((change) => change.relativePath),
        ];
        await runMigrationGit(loomworkDir, ['add', '--', ...pathsToStage]);
        const msg = formatBacklogCommitMessage('migrate states to English (schemaVersion 2)');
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
