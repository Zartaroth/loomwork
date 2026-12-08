import type { Command } from 'commander';
import { BacklogError, ROSTER_KEY_REGEX } from '@loomwork/core';

const RESERVED_TIERS = new Set(['owner', 'orchestrator', 'system', 'worker']);

export type RunAsInnerFn = (argv: string[], env: NodeJS.ProcessEnv) => Promise<void>;

export function registerAsCommand(
  program: Command,
  baseEnv: NodeJS.ProcessEnv,
  runInner: RunAsInnerFn,
): void {
  program
    .command('as <role> [command...]')
    .description('Run a loomwork command under LOOMWORK_ROLE/LOOMWORK_TIER (manual mode)')
    .option('--tier <tier>', 'Worker tier (only valid when role is worker)')
    .action(async (rawRole: string, commandArgs: string[] = [], opts: { tier?: string }) => {
      const role = rawRole.trim();
      if (role !== 'owner' && role !== 'orchestrator' && role !== 'worker') {
        throw new BacklogError(
          'VALIDATION_ERROR',
          `Invalid role "${rawRole}". Expected owner, orchestrator, or worker.`,
        );
      }

      const tier = opts.tier?.trim();
      if (tier !== undefined) {
        if (role !== 'worker') {
          throw new BacklogError('VALIDATION_ERROR', '--tier can only be used with role "worker".');
        }
        if (!ROSTER_KEY_REGEX.test(tier) || RESERVED_TIERS.has(tier)) {
          throw new BacklogError(
            'VALIDATION_ERROR',
            `Invalid tier "${tier}": expected a kebab-case key other than owner/orchestrator/system/worker.`,
          );
        }
      }

      if (commandArgs.length === 0) {
        throw new BacklogError(
          'VALIDATION_ERROR',
          'Specify a loomwork command to execute (e.g. loomwork as orchestrator -- show LW-0001).',
        );
      }

      if (commandArgs[0] === 'as') {
        throw new BacklogError('VALIDATION_ERROR', 'Nested "as" commands are not allowed.');
      }

      const nextEnv: NodeJS.ProcessEnv = { ...baseEnv, LOOMWORK_ROLE: role };
      if (tier !== undefined) {
        nextEnv.LOOMWORK_TIER = tier;
      } else {
        delete nextEnv.LOOMWORK_TIER;
      }

      await runInner(['node', 'loomwork', ...commandArgs], nextEnv);
    });
}
