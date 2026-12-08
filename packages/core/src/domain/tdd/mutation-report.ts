import { createHash } from 'node:crypto';
import { z } from 'zod';
import { BacklogError } from '../shared/index.ts';

const StrykerLocationPointSchema = z.object({
  line: z.number().int().nonnegative(),
  column: z.number().int().nonnegative().optional(),
});

const StrykerMutantSchema = z.object({
  id: z.string().optional(),
  mutatorName: z.string().min(1),
  replacement: z.string().optional(),
  location: z.object({
    start: StrykerLocationPointSchema,
    end: StrykerLocationPointSchema.optional(),
  }),
  status: z.string().min(1),
});

const StrykerFileResultSchema = z.object({
  language: z.string().optional(),
  source: z.string().optional(),
  mutants: z.array(StrykerMutantSchema),
});

export const StrykerReportSchema = z.object({
  schemaVersion: z.string().optional(),
  files: z.record(z.string(), StrykerFileResultSchema),
});

export type StrykerReport = z.infer<typeof StrykerReportSchema>;

export interface SurvivingMutantSummary {
  id: string;
  line: number;
  mutatorName: string;
  replacement: string;
}

export interface FileSurvivorGroup {
  file: string;
  mutants: SurvivingMutantSummary[];
}

export interface MutationTargetRef {
  file: string;
  reportHash: string;
}

export function computeMutationReportHash(rawJson: string): string {
  return createHash('sha256').update(rawJson, 'utf8').digest('hex');
}

export function parseStrykerReport(rawJson: string): StrykerReport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError('VALIDATION_ERROR', `Invalid Stryker JSON report: ${detail}`);
  }
  const result = StrykerReportSchema.safeParse(parsed);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('; ');
    throw new BacklogError('VALIDATION_ERROR', `Invalid Stryker report schema: ${detail}`);
  }
  return result.data;
}

/**
 * Groups mutants with status `Survived` by file and filters by `minSurvivors`.
 */
export function summarizeSurvivingMutants(
  report: StrykerReport,
  minSurvivors = 3,
): FileSurvivorGroup[] {
  const groups: FileSurvivorGroup[] = [];
  for (const [file, entry] of Object.entries(report.files)) {
    const survivors: SurvivingMutantSummary[] = [];
    for (const mutant of entry.mutants) {
      if (mutant.status !== 'Survived') {
        continue;
      }
      survivors.push({
        id: mutant.id ?? '',
        line: mutant.location.start.line,
        mutatorName: mutant.mutatorName,
        replacement: mutant.replacement ?? '',
      });
    }
    if (survivors.length < minSurvivors) {
      continue;
    }
    survivors.sort(
      (a, b) =>
        a.line - b.line || a.mutatorName.localeCompare(b.mutatorName) || a.id.localeCompare(b.id),
    );
    groups.push({ file, mutants: survivors });
  }
  groups.sort((a, b) => b.mutants.length - a.mutants.length || a.file.localeCompare(b.file));
  return groups;
}

export function buildMutationProposalTitle(group: FileSurvivorGroup): string {
  return `Kill ${group.mutants.length} surviving mutants in ${group.file}`;
}

export function buildMutationProposalSpec(group: FileSurvivorGroup, reportHash: string): string {
  const mutantLines = group.mutants.map((mutant) => {
    const replacement = mutant.replacement.replace(/\s+/g, ' ').trim();
    return `- L${mutant.line} · \`${mutant.mutatorName}\` → \`${replacement || '(empty)'}\``;
  });

  return [
    '### Objective',
    '',
    `Kill ${group.mutants.length} surviving mutants reported by Stryker in \`${group.file}\`.`,
    '',
    '### Context',
    '',
    `- Source file: \`${group.file}\``,
    `- Report hash: \`${reportHash}\``,
    `<!-- mutation-import: file=${group.file} report-hash=${reportHash} -->`,
    '',
    '### Scope',
    '',
    `Strengthen tests covering \`${group.file}\` to kill the surviving mutants:`,
    '',
    ...mutantLines,
    '',
    '### Done when',
    '',
    `- [ ] AC1 — Tests cover and kill the listed surviving mutants in \`${group.file}\`.`,
    '- [ ] `pnpm lint`, `pnpm typecheck`, and affected tests pass.',
  ].join('\n');
}

const MUTATION_COMMENT_REGEX =
  /<!--\s*mutation-import:\s*file=(\S+)\s+report-hash=([0-9a-f]{64})\s*-->/gi;

export function extractMutationTargetsFromSpec(spec: string): MutationTargetRef[] {
  const refs: MutationTargetRef[] = [];
  for (const match of spec.matchAll(MUTATION_COMMENT_REGEX)) {
    const file = match[1];
    const reportHash = match[2];
    if (file && reportHash) {
      refs.push({ file, reportHash });
    }
  }
  return refs;
}
