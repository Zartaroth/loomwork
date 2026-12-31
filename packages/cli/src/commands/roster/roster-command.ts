import type { Command } from 'commander';
import { BacklogError, mergeRuleOf, type BacklogService, type RosterEntry } from '@loomwork/core';
import { printJson, writeStderr, writeStdout } from '../../format/index.ts';
import { addJsonOption, isJsonMode } from '../../lib/index.ts';
import { printSyncReport } from '../agents/report.ts';
import { resolveRepoRoot } from '../agents/context.ts';
import { applyRosterEntry, type AppliedRoster } from './apply.ts';
import {
  entryFromSubstitute,
  firstInstalledSubstitute,
  nextEntry,
  normalizeToolName,
} from './entry.ts';
import { describeEntry, formatRosterTable } from './format.ts';
import { assertKnownTool, assertNotOrchestrator, rosterEntryOf } from './guards.ts';
import { createInstalledCheck, notInstalledWarning } from './tool-installed.ts';

interface SetFlags {
  model?: string;
  effort?: string;
}

interface FallbackFlags {
  use?: boolean;
}

export interface RosterCommandOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly onAfterWrite?: () => void;
}

function printApplied(applied: AppliedRoster, warnings: readonly string[], summary: string): void {
  for (const warning of warnings) {
    writeStderr(`! ${warning}`);
  }
  writeStdout(summary);
  printSyncReport(applied.files, applied.tools, false);
  if (applied.files.conflicts.length > 0) {
    writeStdout('Some files were left as they were: see `loomwork agents sync --force`.');
  }
}

export function registerRosterCommand(
  program: Command,
  getService: () => BacklogService,
  callerCwd: string,
  options: RosterCommandOptions,
): void {
  const roster = program
    .command('roster')
    .description('Show or change which AI fills each role (Owner/Orchestrator only)');
  const installedCheck = () => createInstalledCheck(resolveRepoRoot(callerCwd), options.env);

  addJsonOption(
    roster.command('show').description('Print the tool, model and effort of each role'),
  ).action(async (_flags: unknown, cmd: Command) => {
    await getService().assertCanManageRoster();
    const config = await getService().getConfig();
    if (isJsonMode(cmd)) {
      printJson({ ok: true, roster: config.roster, merge: mergeRuleOf(config) });
      return;
    }
    for (const line of formatRosterTable(config.roster)) {
      writeStdout(line);
    }
    writeStdout(`merge: ${mergeRuleOf(config)}`);
  });

  addJsonOption(
    roster
      .command('set <role> <tool>')
      .description('Give a role to another AI tool and regenerate the instructions')
      .option(
        '--model <model>',
        'model of the tool; dropped when the tool changes and none is given',
      )
      .option('--effort <effort>', 'effort or reasoning level; dropped like the model'),
  ).action(async (role: string, toolInput: string, flags: SetFlags, cmd: Command) => {
    await getService().assertCanManageRoster();
    assertNotOrchestrator(role);
    const tool = normalizeToolName(toolInput);
    const config = await getService().getConfig();
    const previous = rosterEntryOf(config, role);
    assertKnownTool(tool, role);
    const entry = nextEntry(previous, tool, flags);
    const warnings = installedCheck()(tool) ? [] : [notInstalledWarning(role, tool)];
    const applied = await applyRosterEntry(
      getService,
      callerCwd,
      role,
      entry,
      options.onAfterWrite,
    );
    const ok = applied.files.conflicts.length === 0;
    if (isJsonMode(cmd)) {
      printJson({
        ok,
        role,
        previous,
        entry,
        warnings,
        commitSha: applied.commitSha,
        files: applied.files,
      });
    } else {
      printApplied(
        applied,
        warnings,
        `roster ${role}: ${describeEntry(previous)} -> ${describeEntry(entry)}`,
      );
    }
    process.exitCode = ok ? 0 : 1;
  });

  addJsonOption(
    roster
      .command('fallback <role>')
      .description('Say which substitute would take over a role; --use applies it')
      .option('--use', 'apply the proposed substitute (nothing applies it alone)'),
  ).action(async (role: string, flags: FallbackFlags, cmd: Command) => {
    await getService().assertCanManageRoster();
    if (flags.use === true) {
      assertNotOrchestrator(role);
    }
    const config = await getService().getConfig();
    const current = rosterEntryOf(config, role);
    if (current.fallback === undefined) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `The role "${role}" has no fallback list. Add one with \`loomwork config set roster.${role}.fallback '[{"tool":"<tool>"}]'\`.`,
      );
    }
    const proposal = firstInstalledSubstitute(current, installedCheck());
    if (proposal === null) {
      const names = current.fallback.map((item) => item.tool).join(', ');
      throw new BacklogError(
        'VALIDATION_ERROR',
        `No installed substitute for "${role}" among: ${names}. Install one of them first.`,
      );
    }
    const entry: RosterEntry = entryFromSubstitute(proposal.chosen, proposal.rest, current);
    if (flags.use !== true) {
      if (isJsonMode(cmd)) {
        printJson({ ok: true, role, proposed: proposal.chosen, applied: false });
      } else {
        writeStdout(
          `roster ${role}: proposes ${describeEntry(proposal.chosen)} in place of ${describeEntry(current)}. Nothing changed; apply it with \`loomwork roster fallback ${role} --use\`.`,
        );
      }
      return;
    }
    const applied = await applyRosterEntry(
      getService,
      callerCwd,
      role,
      entry,
      options.onAfterWrite,
    );
    const ok = applied.files.conflicts.length === 0;
    if (isJsonMode(cmd)) {
      printJson({
        ok,
        role,
        proposed: proposal.chosen,
        applied: true,
        previous: current,
        entry,
        files: applied.files,
      });
    } else {
      printApplied(
        applied,
        [],
        `roster ${role}: ${describeEntry(current)} -> ${describeEntry(entry)}`,
      );
      const back = [
        'loomwork roster set',
        role,
        current.tool,
        ...(current.model === undefined ? [] : ['--model', current.model]),
        ...(current.effort === undefined ? [] : ['--effort', current.effort]),
      ].join(' ');
      writeStdout(
        `${describeEntry(current)} is now the last substitute of "${role}". To go back: \`${back}\`.`,
      );
    }
    process.exitCode = ok ? 0 : 1;
  });
}
