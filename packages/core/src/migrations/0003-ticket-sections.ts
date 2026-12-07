import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import {
  canonicalizeLegacyFrontmatter,
  serializeBacklogConfig,
  serializeLegacyTicket,
} from '../domain/codec.ts';
import { BacklogError } from '../domain/errors.ts';
import {
  BacklogConfigV2Schema,
  BacklogConfigV3Schema,
  TicketFrontmatterV2Schema,
} from '../domain/schema.ts';
import {
  appendLogEntry,
  inspectTicketSections,
  parseTicketSections,
  serializeTicketSections,
} from '../domain/sections.ts';
import type { BacklogConfigV2, BacklogConfigV3, TicketSections } from '../domain/types.ts';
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

interface MigratedTicketChange {
  relativePath: string;
  absolutePath: string;
  nextContent: string;
  movedCommentsCount: number;
}

const V3_SCHEMA_VERSION = 3;

export function migrateV2ConfigToV3(v2Config: BacklogConfigV2): BacklogConfigV3 {
  return BacklogConfigV3Schema.parse({
    ...v2Config,
    schemaVersion: V3_SCHEMA_VERSION,
  });
}

export function migrateV2TicketToV3(
  rawContent: string,
  relativePath: string,
): { nextContent: string; movedCommentsCount: number } {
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

  let parsedYaml: unknown;
  try {
    parsedYaml = parseYaml(rawYaml);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError(
      'INVALID_TICKET',
      `YAML inválido en el frontmatter de ${relativePath}: ${detail}`,
    );
  }

  const validated = TicketFrontmatterV2Schema.safeParse(parsedYaml);
  if (!validated.success) {
    const detail = validated.error.issues
      .map((issue) => `${issue.path.join('.') || 'raíz'}: ${issue.message}`)
      .join('; ');
    throw new BacklogError('INVALID_TICKET', `Ticket v2 inválido en ${relativePath}: ${detail}`);
  }

  const v2Data = validated.data;
  const inspection = inspectTicketSections(rawBody);
  const baseSections: TicketSections = inspection.hasAllCanonicalHeadings
    ? inspection.sections
    : {
        spec: parseTicketSections(rawBody).spec || rawBody.trim(),
        plan: '',
        log: '',
        report: '',
      };

  // Si el cuerpo ya tenía las cuatro secciones pero tenía contenido sin encabezado antes, ya está en spec.
  // Si no tenía los cuatro encabezados y tenía alguna sección parcial, envolvemos todo el cuerpo previo en Spec
  // salvo que el cuerpo estuviera vacío.
  let nextSpec = baseSections.spec;
  if (!inspection.hasAllCanonicalHeadings) {
    const trimmedRaw = rawBody.replace(/^\n+/, '').replace(/\s+$/, '');
    nextSpec = trimmedRaw;
  }

  let nextLog = baseSections.log;
  const sortedComments = [...v2Data.comments].sort((a, b) => a.at.localeCompare(b.at));
  for (const comment of sortedComments) {
    nextLog = appendLogEntry(nextLog, comment.at, comment.by, comment.text);
  }

  const nextSections: TicketSections = {
    spec: nextSpec,
    plan: inspection.hasAllCanonicalHeadings ? baseSections.plan : '',
    log: nextLog,
    report: inspection.hasAllCanonicalHeadings ? baseSections.report : '',
  };

  const frontmatterV3 = canonicalizeLegacyFrontmatter(v2Data);
  const nextSectionsBody = serializeTicketSections(nextSections);

  return {
    nextContent: serializeLegacyTicket({
      frontmatter: frontmatterV3,
      sections: nextSections,
      body: nextSectionsBody,
    }),
    movedCommentsCount: sortedComments.length,
  };
}

export const migration0003TicketSections: BacklogMigration = {
  id: '0003-ticket-sections',
  description:
    'Migrar cuerpos de tickets a secciones Spec/Plan/Log/Report, mover comments a Log y subir schemaVersion a 3',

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
      rawRecord.schemaVersion >= V3_SCHEMA_VERSION
    ) {
      return emptyMigrationResult(this.id, this.description);
    }

    if (ctx.dryRun && typeof rawRecord.schemaVersion === 'number' && rawRecord.schemaVersion < 2) {
      const ticketFiles = await listTicketFiles(loomworkDir);
      const hasOrigin = await migrationHasOriginRemote(mainWorktreeDir);
      const pushSkipReason = resolvePushSkipReason(ctx, hasOrigin);
      return {
        ...emptyMigrationResult(this.id, this.description),
        plan: [
          `Actualizar ${LOOMWORK_CONFIG_FILE} de schemaVersion 2 a ${V3_SCHEMA_VERSION}`,
          `Migrar ${ticketFiles.length} ticket(s) a secciones Spec/Plan/Log/Report y mover comentarios a Log (tras 0002-english-states)`,
          pushSkipReason
            ? `Omitir push de "${LOOMWORK_BRANCH}" (${pushSkipReason})`
            : `Hacer push de "${LOOMWORK_BRANCH}" a origin`,
        ],
        pushSkippedReason: pushSkipReason,
      };
    }

    const v2Validation = BacklogConfigV2Schema.safeParse(parsedRaw);
    if (!v2Validation.success) {
      const detail = v2Validation.error.issues
        .map((issue) => `${issue.path.join('.') || 'raíz'}: ${issue.message}`)
        .join('; ');
      throw new BacklogError(
        'INVALID_CONFIG',
        `Configuración v2 inválida en ${LOOMWORK_CONFIG_FILE}: ${detail}`,
      );
    }

    const nextConfig = migrateV2ConfigToV3(v2Validation.data);
    const nextConfigRaw = serializeBacklogConfig(nextConfig);
    const diff = buildConfigDiff(
      `a/${LOOMWORK_CONFIG_FILE}`,
      rawConfig,
      `b/${LOOMWORK_CONFIG_FILE}`,
      nextConfigRaw,
    );

    const ticketFiles = await listTicketFiles(loomworkDir);
    const ticketChanges: MigratedTicketChange[] = [];
    let totalCommentsMoved = 0;

    for (const file of ticketFiles) {
      const { nextContent, movedCommentsCount } = migrateV2TicketToV3(
        file.rawContent,
        file.relativePath,
      );
      totalCommentsMoved += movedCommentsCount;
      if (nextContent !== file.rawContent) {
        ticketChanges.push({
          relativePath: file.relativePath,
          absolutePath: path.join(loomworkDir, file.relativePath),
          nextContent,
          movedCommentsCount,
        });
      }
    }

    const hasOrigin = await migrationHasOriginRemote(mainWorktreeDir);
    const pushSkipReason = resolvePushSkipReason(ctx, hasOrigin);

    const plan: string[] = [
      `Actualizar ${LOOMWORK_CONFIG_FILE} de schemaVersion 2 a ${V3_SCHEMA_VERSION}`,
      `Migrar ${ticketChanges.length} ticket(s) a secciones Spec/Plan/Log/Report y mover ${totalCommentsMoved} comentario(s) a Log`,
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
        for (const change of ticketChanges) {
          await fs.writeFile(change.absolutePath, change.nextContent, 'utf8');
        }
        const pathsToStage = [
          LOOMWORK_CONFIG_FILE,
          ...ticketChanges.map((change) => change.relativePath),
        ];
        await runMigrationGit(loomworkDir, ['add', '--', ...pathsToStage]);
        const msg = formatBacklogCommitMessage(
          'migrar secciones de tickets y log (schemaVersion 3)',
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
