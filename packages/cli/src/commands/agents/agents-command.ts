import type { Command } from 'commander';
import { checkAgentFiles, syncAgentFiles } from '@loomwork/agents';
import type { BacklogService } from '@loomwork/core';
import { printJson } from '../../format/index.ts';
import { addJsonOption, isJsonMode } from '../../lib/index.ts';
import { loadAgentsContext } from './context.ts';
import { findRosterGaps } from './roster-gaps.ts';
import { printCheckReport, printSyncReport, warnUnknownTools } from './report.ts';

interface SyncFlags {
  tools?: string;
  dryRun?: boolean;
  force?: boolean;
}

export function registerAgentsCommand(
  program: Command,
  getService: () => BacklogService,
  callerCwd: string,
): void {
  const agents = program
    .command('agents')
    .description('Generate and check the instructions and skills of each AI tool');

  addJsonOption(
    agents
      .command('sync')
      .description('Write the generated agent files and remove stale generated ones')
      .option('--tools <list>', 'comma-separated tools; overrides agents.tools and the roster')
      .option('--dry-run', 'show what would change without writing')
      .option('--force', 'overwrite target files that lack the generated header'),
  ).action(async (flags: SyncFlags, cmd: Command) => {
    const context = await loadAgentsContext(getService, callerCwd, flags.tools);
    const dryRun = flags.dryRun === true;
    const result = syncAgentFiles({
      root: context.root,
      tools: context.selection.tools,
      templateVars: context.templateVars,
      merge: context.merge,
      dryRun,
      force: flags.force === true,
    });
    const ok = result.conflicts.length === 0;
    if (isJsonMode(cmd)) {
      printJson({
        ok,
        dryRun,
        tools: context.selection.tools,
        unknown: context.selection.unknown,
        ...result,
      });
    } else {
      warnUnknownTools(context.selection);
      printSyncReport(result, context.selection.tools, dryRun);
    }
    process.exitCode = ok ? 0 : 1;
  });

  addJsonOption(
    agents
      .command('check')
      .description('Fail when generated agent files are missing, edited or stale; writes nothing')
      .option('--tools <list>', 'comma-separated tools; overrides agents.tools and the roster'),
  ).action(async (flags: SyncFlags, cmd: Command) => {
    const context = await loadAgentsContext(getService, callerCwd, flags.tools);
    const result = checkAgentFiles({
      root: context.root,
      tools: context.selection.tools,
      templateVars: context.templateVars,
      merge: context.merge,
    });
    const rosterGaps = context.toolsOverridden ? [] : findRosterGaps(context, result.missing);
    if (isJsonMode(cmd)) {
      printJson({
        tools: context.selection.tools,
        unknown: context.selection.unknown,
        rosterGaps,
        ...result,
      });
    } else {
      warnUnknownTools(context.selection);
      printCheckReport(result, context.selection.tools, rosterGaps);
    }
    process.exitCode = result.ok ? 0 : 1;
  });
}
