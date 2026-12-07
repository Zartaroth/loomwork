import type { Command } from 'commander';
import type { BacklogService } from '../core/service.ts';
import type { EpicMutationResult } from '../core/service-types.ts';
import { EpicStatusSchema } from '../domain/schema.ts';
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
  const epic = program.command('epic').description('Gestiona las épicas del backlog');

  addJsonOption(
    epic
      .command('create')
      .description('Crea una nueva épica en estado open')
      .requiredOption('--title <titulo>', 'Título de la épica')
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
    emitEpicMutation(result, 'épica creada', cmd, onAfterWrite);
  });

  addJsonOption(
    epic
      .command('edit <epic>')
      .description('Edita título, fase, enlace SDD o cuerpo de una épica')
      .option('--title <titulo>', 'Nuevo título')
      .option('--phase <N>', 'Nueva fase (id de fase o "null"/"none")')
      .option('--sdd <enlace>', 'Nuevo enlace SDD (o "none"/"null")')
      .option('--body-file <fichero>', 'Fichero Markdown con la nueva descripción'),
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
    emitEpicMutation(result, 'épica actualizada', cmd, onAfterWrite);
  });

  addJsonOption(
    epic
      .command('list')
      .description('Lista las épicas del backlog con su progreso')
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
      writeStdout('No hay épicas que coincidan con el filtro.');
      return;
    }
    for (const entry of epics) {
      writeStdout(formatEpicRow(entry));
    }
  });

  addJsonOption(
    epic.command('show <epic>').description('Muestra detalle, progreso y tickets de una épica'),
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
      .description('Cierra una épica (requiere todos sus tickets en done o discarded)'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const result = await getService().closeEpic(parseEpicId(rawId));
    emitEpicMutation(result, 'épica cerrada', cmd, onAfterWrite);
  });

  addJsonOption(
    epic
      .command('discard <epic>')
      .description('Descarta una épica (requiere no tener tickets no descartados)')
      .requiredOption('--reason <motivo>', 'Motivo del descarte'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().discardEpic(parseEpicId(rawId), opts.reason);
    emitEpicMutation(result, 'épica descartada', cmd, onAfterWrite);
  });

  addJsonOption(
    epic
      .command('reopen <epic>')
      .description('Reabre una épica cerrada o descartada (→ open)')
      .option('--reason <motivo>', 'Motivo opcional'),
  ).action(async (rawId: string, opts: { reason?: string }, cmd: Command) => {
    const result = await getService().reopenEpic(parseEpicId(rawId), opts.reason);
    emitEpicMutation(result, 'épica reabierta', cmd, onAfterWrite);
  });
}
