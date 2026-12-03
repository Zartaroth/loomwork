import type { Command } from 'commander';
import type { BacklogService } from '../core/service.ts';
import { BacklogError } from '../domain/errors.ts';
import { AgentNameSchema, TicketAreaSchema, TicketStatusSchema } from '../domain/schema.ts';
import { addJsonOption, isJsonMode, parsePhase, parseTicketId } from './cli-parsers.ts';
import {
  formatBoard,
  formatCheck,
  formatInitResult,
  formatTicketDetail,
  formatTicketRow,
  formatWhoami,
  printJson,
  writeStdout,
} from './formatters.ts';

export function registerQueryCommands(program: Command, getService: () => BacklogService): void {
  addJsonOption(
    program
      .command('init')
      .description(
        'Crea la rama huérfana backlog, el worktree .backlog/ y la configuración inicial',
      ),
  ).action(async (_opts, cmd: Command) => {
    const res = await getService().init();
    if (isJsonMode(cmd)) {
      printJson({ ok: true, result: res });
      return;
    }
    writeStdout(formatInitResult(res));
  });

  addJsonOption(
    program
      .command('whoami')
      .description('Muestra qué rol deduce el núcleo para quien ejecuta el comando'),
  ).action(async (_opts, cmd: Command) => {
    const actor = await getService().whoami();
    if (isJsonMode(cmd)) {
      printJson({ ok: true, actor });
      return;
    }
    writeStdout(formatWhoami(actor));
  });

  addJsonOption(
    program
      .command('list')
      .description('Lista los tickets del backlog con filtros opcionales')
      .option('--phase <N>', 'Filtrar por fase (0-5 o null)')
      .option('--status <estado>', 'Filtrar por estado')
      .option('--agent <agente>', 'Filtrar por agente')
      .option('--area <area>', 'Filtrar por área')
      .option('--mine', 'Mostrar solo mis tickets'),
  ).action(async (opts: Record<string, unknown>, cmd: Command) => {
    const tickets = await getService().list({
      phase: typeof opts.phase === 'string' ? parsePhase(opts.phase) : undefined,
      status: typeof opts.status === 'string' ? TicketStatusSchema.parse(opts.status) : undefined,
      agent: typeof opts.agent === 'string' ? AgentNameSchema.parse(opts.agent) : undefined,
      area: typeof opts.area === 'string' ? TicketAreaSchema.parse(opts.area) : undefined,
      mine: Boolean(opts.mine),
    });
    if (isJsonMode(cmd)) {
      printJson({ ok: true, tickets });
      return;
    }
    if (tickets.length === 0) {
      writeStdout('No hay tickets que coincidan con el filtro.');
      return;
    }
    for (const ticket of tickets) {
      writeStdout(formatTicketRow(ticket));
    }
  });

  addJsonOption(
    program.command('show <id>').description('Muestra el ticket completo con su spec e historial'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const ticket = await getService().show(parseTicketId(rawId));
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ticket });
      return;
    }
    writeStdout(formatTicketDetail(ticket));
  });

  addJsonOption(
    program.command('check').description('Valida esquema, dependencias, ciclos e historial'),
  ).action(async (_opts, cmd: Command) => {
    const result = await getService().check();
    if (isJsonMode(cmd)) {
      printJson(result);
    } else {
      writeStdout(formatCheck(result));
    }
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

  addJsonOption(
    program
      .command('board')
      .description('Muestra el resumen por columnas en la terminal')
      .option('--phase <N>', 'Filtrar por fase (0-5 o null)'),
  ).action(async (opts: { phase?: string }, cmd: Command) => {
    const summary = await getService().board(
      opts.phase !== undefined ? parsePhase(opts.phase) : undefined,
    );
    if (isJsonMode(cmd)) {
      printJson({ ok: true, board: summary });
      return;
    }
    writeStdout(formatBoard(summary));
  });

  addJsonOption(
    program
      .command('sync')
      .description('Sincroniza el backlog con GitHub Projects (pendiente de BK-2)')
      .option('--dry-run', 'Simular sincronización')
      .option('--init', 'Inicializar estructura en GitHub'),
  ).action((_opts, cmd: Command) => {
    const error = new BacklogError('NOT_IMPLEMENTED', 'pendiente de BK-2');
    if (isJsonMode(cmd)) {
      printJson({ ok: false, error: { code: error.code, message: error.message } });
      process.exitCode = 1;
      return;
    }
    throw error;
  });
}
