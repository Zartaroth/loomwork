import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import {
  canonicalizeEpicFrontmatter,
  canonicalizeFrontmatter,
  serializeBacklogConfig,
  serializeEpic,
  serializeTicket,
} from '../domain/codec.ts';
import { BacklogError } from '../domain/errors.ts';
import {
  BacklogConfigSchema,
  BacklogConfigV3Schema,
  EpicFrontmatterV3Schema,
  TicketFrontmatterV3Schema,
} from '../domain/schema.ts';
import { inspectTicketSections, serializeTicketSections } from '../domain/sections.ts';
import type {
  ActorName,
  BacklogConfig,
  BacklogConfigV3,
  Epic,
  LegacyActorName,
  LegacyAgentName,
  Ticket,
  TicketRole,
  TicketSections,
} from '../domain/types.ts';
import { listEpicFiles } from '../infra/epic-storage.ts';
import { formatBacklogCommitMessage } from '../infra/git.ts';
import { withBacklogLock } from '../infra/lock.ts';
import { listTicketFiles } from '../infra/storage.ts';
import {
  CURRENT_SCHEMA_VERSION,
  LOOMWORK_BRANCH,
  LOOMWORK_CONFIG_FILE,
  LOOMWORK_DIR,
} from '../infra/storage-constants.ts';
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
const LEGACY_LOG_LINE_REGEX = /^(- \S+ · )(titular|opus|sistema|agy|sonnet|haiku)( · .+)$/;

export const LEGACY_AGENT_TO_ROLE: Readonly<Record<LegacyAgentName, TicketRole>> = {
  agy: 'builder',
  sonnet: 'solver',
  haiku: 'runner',
  opus: 'orchestrator',
  titular: 'owner',
};

export const LEGACY_ACTOR_TO_ACTOR: Readonly<Record<LegacyActorName, ActorName>> = {
  titular: 'owner',
  opus: 'orchestrator',
  sistema: 'system',
  agy: 'worker:builder',
  sonnet: 'worker:solver',
  haiku: 'worker:runner',
};

interface FileChange {
  relativePath: string;
  absolutePath: string;
  nextContent: string;
}

export function migrateV3ConfigToV4(v3Config: BacklogConfigV3): BacklogConfig {
  const { agents: _droppedAgents, ...restFields } = v3Config.fields;
  return BacklogConfigSchema.parse({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    project: v3Config.project,
    phases: v3Config.phases,
    statuses: v3Config.statuses,
    fields: restFields,
    roles: {
      owner: v3Config.roles.titular,
      orchestrator: v3Config.roles.opus,
      worker: v3Config.roles.worker,
      system: v3Config.roles.sistema,
    },
    roster: v3Config.roster,
    github: v3Config.github,
    orca: v3Config.orca,
    ...(v3Config.wip !== undefined ? { wip: v3Config.wip } : {}),
    ...(v3Config.dor !== undefined ? { dor: v3Config.dor } : {}),
    ...(v3Config.tdd !== undefined ? { tdd: v3Config.tdd } : {}),
  });
}

function migrateLegacyLogActors(logMarkdown: string): string {
  return logMarkdown
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      const match = LEGACY_LOG_LINE_REGEX.exec(line.trim());
      if (!match) return line;
      const legacyActor = match[2] as LegacyActorName;
      return `${match[1]}${LEGACY_ACTOR_TO_ACTOR[legacyActor]}${match[3]}`;
    })
    .join('\n');
}

function splitYamlAndBody(
  rawContent: string,
  relativePath: string,
): { parsedYaml: unknown; rawBody: string } {
  const normalized = rawContent.replace(/\r\n/g, '\n');
  const match = FRONTMATTER_REGEX.exec(normalized);
  if (!match) {
    throw new BacklogError(
      'INVALID_TICKET',
      `El fichero ${relativePath} no contiene un frontmatter YAML delimitado por "---".`,
    );
  }
  const rawYaml = match[1] ?? '';
  const rawBody = match[2] ?? '';
  try {
    return { parsedYaml: parseYaml(rawYaml), rawBody };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError(
      'INVALID_TICKET',
      `YAML inválido en el frontmatter de ${relativePath}: ${detail}`,
    );
  }
}

export function migrateV3TicketToV4(rawContent: string, relativePath: string): string {
  const { parsedYaml, rawBody } = splitYamlAndBody(rawContent, relativePath);
  const validated = TicketFrontmatterV3Schema.safeParse(parsedYaml);
  if (!validated.success) {
    const detail = validated.error.issues
      .map((issue) => `${issue.path.join('.') || 'raíz'}: ${issue.message}`)
      .join('; ');
    throw new BacklogError('INVALID_TICKET', `Ticket v3 inválido en ${relativePath}: ${detail}`);
  }

  const v3Data = validated.data;
  const { agent, ...restFrontmatter } = v3Data;
  const inspection = inspectTicketSections(rawBody);
  const nextSections: TicketSections = {
    spec: inspection.sections.spec,
    plan: inspection.sections.plan,
    log: migrateLegacyLogActors(inspection.sections.log),
    report: inspection.sections.report,
  };

  const nextFrontmatter = canonicalizeFrontmatter({
    ...restFrontmatter,
    role: LEGACY_AGENT_TO_ROLE[agent],
    created: {
      at: v3Data.created.at,
      by: LEGACY_ACTOR_TO_ACTOR[v3Data.created.by],
    },
    history: v3Data.history.map((entry) => ({
      ...entry,
      by: LEGACY_ACTOR_TO_ACTOR[entry.by],
    })),
  });

  const nextTicket: Ticket = {
    frontmatter: nextFrontmatter,
    sections: nextSections,
    body: serializeTicketSections(nextSections),
  };
  return serializeTicket(nextTicket);
}

export function migrateV3EpicToV4(rawContent: string, relativePath: string): string {
  const { parsedYaml, rawBody } = splitYamlAndBody(rawContent, relativePath);
  const validated = EpicFrontmatterV3Schema.safeParse(parsedYaml);
  if (!validated.success) {
    const detail = validated.error.issues
      .map((issue) => `${issue.path.join('.') || 'raíz'}: ${issue.message}`)
      .join('; ');
    throw new BacklogError('INVALID_EPIC', `Épica v3 inválida en ${relativePath}: ${detail}`);
  }

  const v3Data = validated.data;
  const nextFrontmatter = canonicalizeEpicFrontmatter({
    ...v3Data,
    created: {
      at: v3Data.created.at,
      by: LEGACY_ACTOR_TO_ACTOR[v3Data.created.by],
    },
    history: v3Data.history.map((entry) => ({
      ...entry,
      by: LEGACY_ACTOR_TO_ACTOR[entry.by],
    })),
  });

  const nextEpic: Epic = {
    frontmatter: nextFrontmatter,
    body: rawBody,
  };
  return serializeEpic(nextEpic);
}

export const migration0004GenericRoles: BacklogMigration = {
  id: '0004-generic-roles',
  description:
    'Migrar actores y campo agent a roles genéricos (role, owner/orchestrator/system/worker:<tier>, schemaVersion 4)',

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
        `YAML inválido en ${LOOMWORK_CONFIG_FILE}: ${detail}`,
      );
    }

    if (!parsedRaw || typeof parsedRaw !== 'object' || Array.isArray(parsedRaw)) {
      throw new BacklogError('INVALID_CONFIG', `Formato inválido en ${LOOMWORK_CONFIG_FILE}.`);
    }

    const rawRecord = parsedRaw as Record<string, unknown>;
    if (
      typeof rawRecord.schemaVersion === 'number' &&
      rawRecord.schemaVersion >= CURRENT_SCHEMA_VERSION
    ) {
      return emptyMigrationResult(this.id, this.description);
    }

    if (ctx.dryRun && typeof rawRecord.schemaVersion === 'number' && rawRecord.schemaVersion < 3) {
      const [ticketFiles, epicFiles] = await Promise.all([
        listTicketFiles(loomworkDir),
        listEpicFiles(loomworkDir),
      ]);
      const hasOrigin = await migrationHasOriginRemote(mainWorktreeDir);
      const pushSkipReason = resolvePushSkipReason(ctx, hasOrigin);
      return {
        ...emptyMigrationResult(this.id, this.description),
        plan: [
          `Actualizar ${LOOMWORK_CONFIG_FILE} de schemaVersion 3 a ${CURRENT_SCHEMA_VERSION} y eliminar fields.agents`,
          `Migrar ${ticketFiles.length} ticket(s) y ${epicFiles.length} épica(s) a roles genéricos`,
          pushSkipReason
            ? `Omitir push de "${LOOMWORK_BRANCH}" (${pushSkipReason})`
            : `Hacer push de "${LOOMWORK_BRANCH}" a origin`,
        ],
        pushSkippedReason: pushSkipReason,
      };
    }

    const v3Validation = BacklogConfigV3Schema.safeParse(parsedRaw);
    if (!v3Validation.success) {
      const detail = v3Validation.error.issues
        .map((issue) => `${issue.path.join('.') || 'raíz'}: ${issue.message}`)
        .join('; ');
      throw new BacklogError(
        'INVALID_CONFIG',
        `Configuración v3 inválida en ${LOOMWORK_CONFIG_FILE}: ${detail}`,
      );
    }

    const nextConfig = migrateV3ConfigToV4(v3Validation.data);
    const nextConfigRaw = serializeBacklogConfig(nextConfig);
    const diff = buildConfigDiff(
      `a/${LOOMWORK_CONFIG_FILE}`,
      rawConfig,
      `b/${LOOMWORK_CONFIG_FILE}`,
      nextConfigRaw,
    );

    const [ticketFiles, epicFiles] = await Promise.all([
      listTicketFiles(loomworkDir),
      listEpicFiles(loomworkDir),
    ]);

    const fileChanges: FileChange[] = [];
    for (const file of ticketFiles) {
      const nextContent = migrateV3TicketToV4(file.rawContent, file.relativePath);
      if (nextContent !== file.rawContent) {
        fileChanges.push({
          relativePath: file.relativePath,
          absolutePath: path.join(loomworkDir, file.relativePath),
          nextContent,
        });
      }
    }
    for (const file of epicFiles) {
      const nextContent = migrateV3EpicToV4(file.rawContent, file.relativePath);
      if (nextContent !== file.rawContent) {
        fileChanges.push({
          relativePath: file.relativePath,
          absolutePath: path.join(loomworkDir, file.relativePath),
          nextContent,
        });
      }
    }

    const hasOrigin = await migrationHasOriginRemote(mainWorktreeDir);
    const pushSkipReason = resolvePushSkipReason(ctx, hasOrigin);

    const plan: string[] = [
      `Actualizar ${LOOMWORK_CONFIG_FILE} de schemaVersion 3 a ${CURRENT_SCHEMA_VERSION} (eliminar fields.agents y usar owner/orchestrator/worker/system)`,
      `Migrar ${fileChanges.length} fichero(s) de tickets y épicas a role/owner/orchestrator/system/worker:<tier>`,
      pushSkipReason
        ? `Omitir push de "${LOOMWORK_BRANCH}" (${pushSkipReason})`
        : `Hacer push de "${LOOMWORK_BRANCH}" a origin`,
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
        for (const change of fileChanges) {
          await fs.writeFile(change.absolutePath, change.nextContent, 'utf8');
        }
        const pathsToStage = [
          LOOMWORK_CONFIG_FILE,
          ...fileChanges.map((change) => change.relativePath),
        ];
        await runMigrationGit(loomworkDir, ['add', '--', ...pathsToStage]);
        const msg = formatBacklogCommitMessage(
          'migrar actores a roles genéricos (schemaVersion 4)',
        );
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
