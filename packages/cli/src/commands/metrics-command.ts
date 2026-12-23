import type { Command } from 'commander';
import { BacklogError, METRICS_GROUPS, type MetricsGroupBy } from '@loomwork/core';
import { formatMetrics, printJson, writeStdout } from '../format/index.ts';
import { addJsonOption, isJsonMode, type ServiceGetter } from '../lib/index.ts';

function parseGroup(raw: string): MetricsGroupBy {
  if ((METRICS_GROUPS as readonly string[]).includes(raw)) {
    return raw as MetricsGroupBy;
  }
  throw new BacklogError(
    'VALIDATION_ERROR',
    `Invalid --group "${raw}". Expected one of: ${METRICS_GROUPS.join(', ')}.`,
  );
}

export function registerMetricsCommand(program: Command, getService: ServiceGetter): void {
  addJsonOption(
    program
      .command('metrics')
      .description(
        'Flow metrics from the backlog history: lead time, cycle time, review rounds, plan rejections, blocked time and throughput',
      )
      .option('--since <date>', 'Keep tickets done (or created, if not done) on or after this date')
      .option('--group <by>', `Group by ${METRICS_GROUPS.join('|')} (default role)`),
  ).action(async (opts: { since?: string; group?: string }, cmd: Command) => {
    const metrics = await getService().metrics({
      since: opts.since,
      group: opts.group === undefined ? undefined : parseGroup(opts.group),
    });
    if (isJsonMode(cmd)) {
      printJson({ ok: true, metrics });
      return;
    }
    writeStdout(formatMetrics(metrics));
  });
}
