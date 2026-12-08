import type { Command } from 'commander';
import type { BacklogService } from '@loomwork/core';
import { parseTicketId } from './cli-parsers.ts';
import { addJsonOption, isJsonMode } from './cli-parsers.ts';
import {
  formatMutationResult,
  formatTestRunResult,
  formatVerifyResult,
  printJson,
  writeStdout,
} from './formatters.ts';

export function registerTddCommands(
  program: Command,
  getService: () => BacklogService,
  onAfterWrite?: () => void,
): void {
  addJsonOption(
    program
      .command('test <id>')
      .description('Run the affected tests of the ticket with compact output and save the full log')
      .option('--all', 'Run the full tdd.testCommand instead of relatedCommand'),
  ).action(async (rawId: string, opts: { all?: boolean }, cmd: Command) => {
    const result = await getService().test(await parseTicketId(rawId, getService), {
      all: Boolean(opts.all),
    });
    if (isJsonMode(cmd)) {
      printJson(result);
    } else {
      writeStdout(formatTestRunResult(result));
    }
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

  addJsonOption(
    program
      .command('red <id>')
      .description('Record the red commit and the contract tests of the ticket')
      .option('--commit <sha>', 'Commit SHA to record (default: HEAD of the current worktree)'),
  ).action(async (rawId: string, opts: { commit?: string }, cmd: Command) => {
    const result = await getService().red(await parseTicketId(rawId, getService), {
      commit: opts.commit,
    });
    onAfterWrite?.();
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, 'commit red registrado'));
  });

  addJsonOption(
    program
      .command('verify <id>')
      .description(
        'Verify the lock of the contract tests against the red commit and write the Report',
      ),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const result = await getService().verify(await parseTicketId(rawId, getService));
    onAfterWrite?.();
    if (isJsonMode(cmd)) {
      printJson(result);
    } else {
      writeStdout(formatVerifyResult(result));
    }
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

  addJsonOption(
    program
      .command('unlock-test <id>')
      .description('Unlock a contract test with a reason (Orchestrator or Owner only)')
      .requiredOption('--file <path>', 'Path of the test file to unlock')
      .requiredOption('--reason <reason>', 'Reason for unlocking'),
  ).action(async (rawId: string, opts: { file: string; reason: string }, cmd: Command) => {
    const result = await getService().unlockTest(await parseTicketId(rawId, getService), {
      file: opts.file,
      reason: opts.reason,
    });
    onAfterWrite?.();
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, `test desbloqueado (${opts.file})`));
  });
}
