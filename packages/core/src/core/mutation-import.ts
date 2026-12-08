import fs from 'node:fs/promises';
import path from 'node:path';
import { BacklogError } from '../domain/errors.ts';
import {
  buildMutationProposalSpec,
  buildMutationProposalTitle,
  computeMutationReportHash,
  extractMutationTargetsFromSpec,
  parseStrykerReport,
  summarizeSurvivingMutants,
} from '../domain/mutation-report.ts';
import { canActorPerformAction } from '../domain/permissions.ts';
import { readAllTickets } from '../infra/storage.ts';
import { executeProposeTicket, type CommitAndPushFn } from './service-ops.ts';
import type {
  LockedBacklogContext,
  MutationImportInput,
  MutationImportResult,
  MutationResult,
} from './service-types.ts';

export const DEFAULT_MUTATION_IMPORT_MAX = 10;
export const DEFAULT_MUTATION_IMPORT_MIN_SURVIVORS = 3;

function assertPositiveIntOption(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new BacklogError('VALIDATION_ERROR', `"${name}" must be an integer >= 1.`);
  }
  return value;
}

async function readReportFile(resolvedPath: string): Promise<string> {
  try {
    return await fs.readFile(resolvedPath, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      throw new BacklogError('VALIDATION_ERROR', `Mutation report not found: ${resolvedPath}`);
    }
    throw error;
  }
}

export async function runMutationImportWorkflow(
  cwd: string,
  input: MutationImportInput,
  withLockedBacklog: <T>(
    owner: string,
    fn: (ctx: LockedBacklogContext) => Promise<T>,
  ) => Promise<T>,
  commitFn: CommitAndPushFn,
): Promise<MutationImportResult> {
  const max = assertPositiveIntOption(input.max ?? DEFAULT_MUTATION_IMPORT_MAX, 'max');
  const minSurvivors = assertPositiveIntOption(
    input.minSurvivors ?? DEFAULT_MUTATION_IMPORT_MIN_SURVIVORS,
    'minSurvivors',
  );
  const resolvedPath = path.resolve(cwd, input.reportPath);
  const rawReport = await readReportFile(resolvedPath);
  const report = parseStrykerReport(rawReport);
  const reportHash = computeMutationReportHash(rawReport);

  return withLockedBacklog('mutation-import', async (ctx) => {
    const parentTicket = ctx.byId.get(input.parent);
    if (!parentTicket) {
      throw new BacklogError(
        'TICKET_NOT_FOUND',
        `Parent ticket "${input.parent}" does not exist in the backlog.`,
      );
    }
    const perm = canActorPerformAction('propose', ctx.actor, parentTicket);
    if (!perm.allowed) {
      throw new BacklogError('PERMISSION_DENIED', perm.reason);
    }

    const existingTickets = await readAllTickets(ctx.backlogDir);
    const alreadyImportedFiles = new Set<string>();
    for (const existing of existingTickets) {
      for (const ref of extractMutationTargetsFromSpec(existing.sections.spec)) {
        if (ref.reportHash === reportHash) {
          alreadyImportedFiles.add(ref.file);
        }
      }
    }

    const totalFiles = Object.keys(report.files).length;
    const eligibleGroups = summarizeSurvivingMutants(report, minSurvivors);
    const remainingQuota = Math.max(0, max - alreadyImportedFiles.size);

    const proposed: MutationResult[] = [];
    const skippedAlreadyImported: string[] = [];
    const skippedByMax: string[] = [];

    for (const group of eligibleGroups) {
      if (alreadyImportedFiles.has(group.file)) {
        skippedAlreadyImported.push(group.file);
        continue;
      }
      if (proposed.length >= remainingQuota) {
        skippedByMax.push(group.file);
        continue;
      }
      const created = await executeProposeTicket(
        ctx,
        {
          parent: input.parent,
          type: 'chore',
          role: 'solver',
          size: 'S',
          title: buildMutationProposalTitle(group),
          spec: buildMutationProposalSpec(group, reportHash),
        },
        commitFn,
      );
      proposed.push(created);
    }

    return {
      reportHash,
      parent: input.parent,
      totalFiles,
      eligibleFiles: eligibleGroups.length,
      proposed,
      skippedAlreadyImported,
      skippedByMax,
    };
  });
}
