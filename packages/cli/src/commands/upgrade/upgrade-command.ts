import type { Command } from 'commander';
import type { BacklogService } from '@loomwork/core';
import { printJson, writeStdout } from '../../format/index.ts';
import { createClackPort, createRealDetectEnv } from '../../installer/index.ts';
import { addJsonOption, isJsonMode } from '../../lib/index.ts';
import { resolveRepoRoot } from '../agents/context.ts';
import { NOTHING_TO_DO, formatPlan } from './format.ts';
import { applyUpgrade, planUpgrade, type UpgradeServices } from './run.ts';

interface UpgradeFlags {
  yes?: boolean;
  dryRun?: boolean;
  deleteLegacyRemote?: boolean;
}

export interface UpgradeCommandOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly isTty?: () => boolean;
}

/**
 * `upgrade`: brings an installed project up to the current Loomwork. It prints the plan first
 * and asks before writing; `--dry-run` writes nothing and a second run has nothing to do.
 */
export function registerUpgradeCommand(
  program: Command,
  getService: () => BacklogService,
  callerCwd: string,
  options: UpgradeCommandOptions,
): void {
  const isTty =
    options.isTty ?? (() => process.stdin.isTTY === true && process.stdout.isTTY === true);
  addJsonOption(
    program
      .command('upgrade')
      .description(
        'Run pending backlog migrations, regenerate the agent files and, in Orca mode, reinstall the plugin when its version changed',
      )
      .option('--yes', 'Apply without asking for confirmation')
      .option('--dry-run', 'Print the plan and write nothing')
      .option(
        '--delete-legacy-remote',
        'After pushing "loomwork", also delete origin/backlog (kept by default)',
      ),
  ).action(async (flags: UpgradeFlags, cmd: Command) => {
    const json = isJsonMode(cmd);
    if (flags.dryRun !== true) {
      // Before anything is read or written: only the Owner or the Orchestrator may apply.
      await getService().assertCanMigrate();
    }
    const services: UpgradeServices = {
      getService,
      callerCwd,
      deleteLegacyRemote: flags.deleteLegacyRemote === true,
      detectEnv: createRealDetectEnv(resolveRepoRoot(callerCwd), options.env),
    };
    const planned = await planUpgrade(services);
    const { plan } = planned;
    const dryRun = flags.dryRun === true;
    if (plan.upToDate) {
      if (json) {
        printJson({ ok: true, dryRun, upToDate: true, applied: false, plan });
      } else {
        writeStdout(NOTHING_TO_DO);
      }
      return;
    }
    if (!json) {
      writeStdout(formatPlan(plan, dryRun));
    }
    if (dryRun) {
      if (json) {
        printJson({ ok: true, dryRun: true, upToDate: false, applied: false, plan });
      }
      return;
    }
    let confirmed = flags.yes === true;
    if (!confirmed && !json && isTty()) {
      confirmed = await createClackPort().confirm({
        id: 'upgrade.confirm',
        message: 'Apply this plan?',
        initial: true,
      });
    }
    if (!confirmed) {
      const hint = 'Nothing was written. Run again with --yes to apply the plan.';
      if (json) {
        printJson({ ok: false, dryRun: false, upToDate: false, applied: false, plan, error: hint });
      } else {
        writeStdout(hint);
      }
      process.exitCode = 1;
      return;
    }
    const lines = await applyUpgrade(services, planned);
    if (json) {
      printJson({ ok: true, dryRun: false, upToDate: false, applied: true, plan, result: lines });
    } else {
      writeStdout(lines.join('\n'));
    }
  });
}
