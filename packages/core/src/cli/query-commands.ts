import type { Command } from 'commander';
import type { BacklogService } from '../core/service.ts';
import { AgentNameSchema, TicketStatusSchema } from '../domain/schema.ts';
import type { GitHubPort } from '../github/port.ts';
import { runGithubSync, runGithubSyncInit } from '../github/sync.ts';
import {
  addJsonOption,
  isJsonMode,
  parseArea,
  parsePhase,
  parseTicketId,
  readPhasesFile,
} from './cli-parsers.ts';
import {
  formatBoard,
  formatCheck,
  formatInitResult,
  formatSyncInitResult,
  formatSyncResult,
  formatTicketDetail,
  formatTicketRow,
  formatWhoami,
  printJson,
  writeStdout,
} from './formatters.ts';

export function registerQueryCommands(
  program: Command,
  getService: () => BacklogService,
  getGitHub: () => GitHubPort,
  callerCwd: string,
): void {
  addJsonOption(
    program
      .command('init')
      .description(
        'Crea la rama huérfana backlog, el worktree .backlog/ y la configuración inicial',
      )
      .option('--name <nombre>', 'Nombre del proyecto (por defecto, la carpeta del repositorio)')
      .option(
        '--prefix <PREFIJO>',
        'Prefijo de los ids de ticket, p. ej. LW (por defecto, derivado del nombre)',
      )
      .option(
        '--areas <areas>',
        'Áreas permitidas separadas por comas (por defecto core,docs,repo)',
      )
      .option(
        '--phases <fichero.yaml>',
        'Fichero YAML con la lista de fases { id, name, description } (por defecto, solo 0 · Backlog)',
      ),
  ).action(async (opts: Record<string, string | undefined>, cmd: Command) => {
    const res = await getService().init({
      name: opts.name,
      prefix: opts.prefix,
      areas: opts.areas
        ?.split(',')
        .map((a) => a.trim())
        .filter(Boolean),
      phases: opts.phases !== undefined ? await readPhasesFile(opts.phases, callerCwd) : undefined,
    });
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
      .option('--phase <N>', 'Filtrar por fase (id de fase o null)')
      .option('--status <estado>', 'Filtrar por estado')
      .option('--agent <agente>', 'Filtrar por agente')
      .option('--area <area>', 'Filtrar por área')
      .option('--mine', 'Mostrar solo mis tickets'),
  ).action(async (opts: Record<string, unknown>, cmd: Command) => {
    const tickets = await getService().list({
      phase: typeof opts.phase === 'string' ? parsePhase(opts.phase) : undefined,
      status: typeof opts.status === 'string' ? TicketStatusSchema.parse(opts.status) : undefined,
      agent: typeof opts.agent === 'string' ? AgentNameSchema.parse(opts.agent) : undefined,
      area: typeof opts.area === 'string' ? await parseArea(opts.area, getService) : undefined,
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
    const ticket = await getService().show(await parseTicketId(rawId, getService));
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
      .option('--phase <N>', 'Filtrar por fase (id de fase o null)'),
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
      .description('Sincroniza el backlog con GitHub Projects (espejo de solo lectura)')
      .option('--dry-run', 'Simula la sincronización sin escribir en GitHub ni en el backlog')
      .option(
        '--init',
        'Inicializa de forma idempotente el Project v2, campos, etiquetas y milestones',
      )
      .option('--quiet', 'Suprime la salida estándar si la sincronización termina sin errores')
      .option('--owner <owner>', 'Propietario del repositorio/Project en GitHub')
      .option('--repo <repo>', 'Nombre del repositorio en GitHub'),
  ).action(
    async (
      opts: {
        dryRun?: boolean;
        init?: boolean;
        quiet?: boolean;
        owner?: string;
        repo?: string;
      },
      cmd: Command,
    ) => {
      const service = getService();
      const github = getGitHub();
      const syncOptions = {
        dryRun: Boolean(opts.dryRun),
        owner: opts.owner,
        repo: opts.repo,
      };

      if (opts.init) {
        const result = await runGithubSyncInit(service, github, syncOptions);
        if (isJsonMode(cmd)) {
          printJson({ ok: true, mode: 'init', result });
          return;
        }
        if (!opts.quiet) {
          writeStdout(formatSyncInitResult(result));
        }
        return;
      }

      const result = await runGithubSync(service, github, syncOptions);
      if (isJsonMode(cmd)) {
        printJson({ ok: true, mode: 'sync', result });
        return;
      }
      if (!opts.quiet) {
        writeStdout(formatSyncResult(result));
      }
    },
  );
}
