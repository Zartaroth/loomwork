import type { Command } from 'commander';
import type { BacklogService, EpicMutationResult } from '@loomwork/core';
import { EpicStatusSchema } from '@loomwork/core';
import { addJsonOption, isJsonMode, parseEpicId, parsePhase, readBodyFile } from './cli-parsers.ts';
import {
  formatEpicDetail,
  formatEpicMutationResult,
  formatEpicRow,
  printJson,
  writeStdout,
} from './formatters.ts';

function emitEpicMutation(
  result: EpicMutationResult,
  verb: string,
  cmd: Command,
  onAfterWrite?: () => void,
): void {
  onAfterWrite?.();
  if (isJsonMode(cmd)) {
    printJson({ ok: true, ...result });
    return;
  }
  writeStdout(formatEpicMutationResult(result, verb));
}

export function registerEpicCommands(
  program: Command,
  getService: () => BacklogService,
  callerCwd: string,
  onAfterWrite?: () => void,
): void {
  const epic = program.command('epic').description('Manage the epics of the backlog');

  addJsonOption(
    epic
      .command('create')
      .description('Create a new epic in status open')
      .requiredOption('--title <title>', 'Epic title')
      .option('--phase <N>', 'Id de fase asociada (opcional)')
      .option('--sdd <enlace>', 'Enlace SDD (p. ej. docs/sdd/04-backlog-model.md#41-hierarchy)')
      .option('--body-file <fichero>', 'Fichero Markdown con objetivo y alcance'),
  ).action(async (opts: Record<string, string | undefined>, cmd: Command) => {
    const body = await readBodyFile(opts.bodyFile, callerCwd);
    const result = await getService().createEpic({
      title: opts.title ?? '',
      phase: opts.phase !== undefined ? parsePhase(opts.phase) : undefined,
      sdd: opts.sdd,
      body,
    });
    emitEpicMutation(result, 'epic created', cmd, onAfterWrite);
  });

  addJsonOption(
    epic
      .command('edit <epic>')
      .description('Edit the title, phase, SDD link or body of an epic')
      .option('--title <title>', 'New title')
      .option('--phase <N>', 'Nueva fase (id de fase o "null"/"none")')
      .option('--sdd <enlace>', 'Nuevo enlace SDD (o "none"/"null")')
      .option('--body-file <file>', 'Markdown file with the new description'),
  ).action(async (rawId: string, opts: Record<string, string | undefined>, cmd: Command) => {
    const body = await readBodyFile(opts.bodyFile, callerCwd);
    const sdd =
      opts.sdd !== undefined
        ? opts.sdd === 'none' || opts.sdd === 'null'
          ? null
          : opts.sdd
        : undefined;
    const result = await getService().editEpic(parseEpicId(rawId), {
      title: opts.title,
      phase: opts.phase !== undefined ? parsePhase(opts.phase) : undefined,
      sdd,
      body,
    });
    emitEpicMutation(result, 'epic updated', cmd, onAfterWrite);
  });

  addJsonOption(
    epic
      .command('list')
      .description('List the epics of the backlog with their progress')
      .option('--status <estado>', 'Filtrar por estado (open|closed|discarded)'),
  ).action(async (opts: { status?: string }, cmd: Command) => {
    const epics = await getService().listEpics({
      status: opts.status !== undefined ? EpicStatusSchema.parse(opts.status) : undefined,
    });
    if (isJsonMode(cmd)) {
      printJson({ ok: true, epics });
      return;
    }
    if (epics.length === 0) {
      writeStdout('No epics match the filter.');
      return;
    }
    for (const entry of epics) {
      writeStdout(formatEpicRow(entry));
    }
  });

  addJsonOption(
    epic.command('show <epic>').description('Show the detail, progress and tickets of an epic'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const detail = await getService().showEpic(parseEpicId(rawId));
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...detail });
      return;
    }
    writeStdout(formatEpicDetail(detail));
  });

  addJsonOption(
    epic
      .command('close <epic>')
      .description('Close an epic (requires all its tickets to be done or discarded)'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const result = await getService().closeEpic(parseEpicId(rawId));
    emitEpicMutation(result, 'epic closed', cmd, onAfterWrite);
  });

  addJsonOption(
    epic
      .command('discard <epic>')
      .description('Discard an epic (requires no tickets that are not discarded)')
      .requiredOption('--reason <motivo>', 'Motivo del descarte'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().discardEpic(parseEpicId(rawId), opts.reason);
    emitEpicMutation(result, 'epic discarded', cmd, onAfterWrite);
  });

  addJsonOption(
    epic
      .command('reopen <epic>')
      .description('Reopen a closed or discarded epic (→ open)')
      .option('--reason <motivo>', 'Motivo opcional'),
  ).action(async (rawId: string, opts: { reason?: string }, cmd: Command) => {
    const result = await getService().reopenEpic(parseEpicId(rawId), opts.reason);
    emitEpicMutation(result, 'epic reopened', cmd, onAfterWrite);
  });
}
