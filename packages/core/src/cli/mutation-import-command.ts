import type { Command } from 'commander';
import type { BacklogService } from '../core/service.ts';
import type { MutationImportResult } from '../core/service-types.ts';
import { addJsonOption, isJsonMode, parsePositiveInt, parseTicketId } from './cli-parsers.ts';
import { printJson, writeStdout } from './formatters.ts';

function formatMutationImportSummary(result: MutationImportResult): string {
  const lines = [
    `mutation-import (${result.reportHash.slice(0, 12)}): ${result.proposed.length} proposal(s) created under ${result.parent} (${result.eligibleFiles} eligible of ${result.totalFiles} file(s)).`,
  ];
  for (const item of result.proposed) {
    lines.push(`  + ${item.ticket.frontmatter.id}: ${item.ticket.frontmatter.title}`);
  }
  if (result.skippedAlreadyImported.length > 0) {
    lines.push(`  · skipped (already imported): ${result.skippedAlreadyImported.join(', ')}`);
  }
  if (result.skippedByMax.length > 0) {
    lines.push(`  · skipped (max limit): ${result.skippedByMax.join(', ')}`);
  }
  return lines.join('\n');
}

export function registerMutationImportCommand(
  program: Command,
  getService: () => BacklogService,
  onAfterWrite?: () => void,
): void {
  addJsonOption(
    program
      .command('mutation-import <report>')
      .description('Proposes solver chore tickets from surviving mutants in a Stryker JSON report')
      .requiredOption('--parent <id>', 'Parent ticket id for the proposed tickets')
      .option('--max <n>', 'Maximum number of proposals to create for this report', '10')
      .option('--min-survivors <n>', 'Minimum surviving mutants required per file', '3'),
  ).action(
    async (
      reportPath: string,
      opts: { parent: string; max?: string; minSurvivors?: string },
      cmd: Command,
    ) => {
      const parent = await parseTicketId(opts.parent, getService);
      const max = opts.max !== undefined ? parsePositiveInt(opts.max, 'max') : 10;
      const minSurvivors =
        opts.minSurvivors !== undefined ? parsePositiveInt(opts.minSurvivors, 'min-survivors') : 3;
      const result = await getService().importMutationReport({
        reportPath,
        parent,
        max,
        minSurvivors,
      });
      if (result.proposed.length > 0) {
        onAfterWrite?.();
      }
      if (isJsonMode(cmd)) {
        printJson({ ok: true, result });
        return;
      }
      writeStdout(formatMutationImportSummary(result));
    },
  );
}
