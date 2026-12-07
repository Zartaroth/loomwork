import type { Command } from 'commander';
import type { BacklogService } from '../core/service.ts';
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
      .description(
        'Ejecuta los tests afectados del ticket con salida compacta y guarda el log completo',
      )
      .option('--all', 'Ejecuta el comando completo tdd.testCommand en lugar de relatedCommand'),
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
      .description('Registra el commit red y los tests del contrato del ticket')
      .option('--commit <sha>', 'Commit SHA a registrar (por defecto HEAD del worktree actual)'),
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
        'Verifica el bloqueo de los tests del contrato frente al commit red y escribe el Report',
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
      .description('Desbloquea un test del contrato con motivo (solo Orchestrator u Owner)')
      .requiredOption('--file <ruta>', 'Ruta del fichero de test a desbloquear')
      .requiredOption('--reason <motivo>', 'Motivo del desbloqueo'),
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
