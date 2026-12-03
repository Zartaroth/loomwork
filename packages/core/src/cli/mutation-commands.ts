import type { Command } from 'commander';
import type { BacklogService } from '../core/service.ts';
import { BacklogError } from '../domain/errors.ts';
import {
  AgentNameSchema,
  TicketPrioritySchema,
  TicketSizeSchema,
  TicketStatusSchema,
  TicketTypeSchema,
} from '../domain/schema.ts';
import { PROPOSE_TYPES, type ProposeType } from '../domain/types.ts';
import {
  addJsonOption,
  isJsonMode,
  parseAreas,
  parseDeps,
  parsePhase,
  parsePositiveInt,
  parseTicketId,
  readBodyFile,
} from './cli-parsers.ts';
import { formatMutationResult, printJson, writeStdout } from './formatters.ts';

export function registerMutationCommands(
  program: Command,
  getService: () => BacklogService,
  callerCwd: string,
): void {
  addJsonOption(
    program
      .command('create')
      .description('Crea un ticket nuevo en estado backlog')
      .requiredOption('--title <titulo>', 'Título del ticket')
      .requiredOption('--type <tipo>', 'Tipo: feature|bug|fix|chore|docs|spike')
      .option('--phase <N>', 'Fase 0-5 o null')
      .option('--area <areas>', 'Áreas separadas por comas')
      .option('--agent <agente>', 'Agente asignado (agy|sonnet|haiku|opus|titular)')
      .option('--size <tamano>', 'Tamaño (S|M|L|XL)')
      .option('--priority <prioridad>', 'Prioridad (alta|media|baja)')
      .option('--deps <ids>', 'Dependencias separadas por comas')
      .option('--parent <id>', 'Ticket parent')
      .option('--branch <rama>', 'Rama asociada')
      .option('--body-file <fichero>', 'Fichero Markdown con la spec'),
  ).action(async (opts: Record<string, string | undefined>, cmd: Command) => {
    const body = await readBodyFile(opts.bodyFile, callerCwd);
    const result = await getService().create({
      title: opts.title ?? '',
      type: TicketTypeSchema.parse(opts.type),
      phase: opts.phase !== undefined ? parsePhase(opts.phase) : null,
      area: opts.area !== undefined ? parseAreas(opts.area) : [],
      agent: opts.agent !== undefined ? AgentNameSchema.parse(opts.agent) : 'agy',
      size: opts.size !== undefined ? TicketSizeSchema.parse(opts.size) : 'M',
      priority: opts.priority !== undefined ? TicketPrioritySchema.parse(opts.priority) : 'media',
      deps: opts.deps !== undefined ? parseDeps(opts.deps) : [],
      parent: opts.parent !== undefined ? parseTicketId(opts.parent) : null,
      branch: opts.branch ?? null,
      body,
    });
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, 'ticket creado'));
  });

  addJsonOption(
    program
      .command('propose')
      .description('Propone un ticket nuevo desde un ticket existente')
      .requiredOption('--parent <id>', 'Ticket padre del que nace la propuesta')
      .requiredOption('--type <tipo>', 'Tipo: feature|bug|fix|chore|docs')
      .requiredOption('--title <titulo>', 'Título de la propuesta')
      .option('--phase <N>', 'Fase 0-5 o null')
      .option('--area <areas>', 'Áreas separadas por comas')
      .option('--agent <agente>', 'Agente sugerido')
      .option('--size <tamano>', 'Tamaño (S|M|L|XL)')
      .option('--priority <prioridad>', 'Prioridad (alta|media|baja)')
      .option('--body-file <fichero>', 'Fichero Markdown con la spec'),
  ).action(async (opts: Record<string, string | undefined>, cmd: Command) => {
    const rawType = opts.type ?? '';
    if (!PROPOSE_TYPES.includes(rawType as ProposeType)) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Tipo inválido para propose: "${rawType}". Permitidos: ${PROPOSE_TYPES.join(', ')}.`,
      );
    }
    const body = await readBodyFile(opts.bodyFile, callerCwd);
    const result = await getService().propose({
      parent: parseTicketId(opts.parent ?? ''),
      type: rawType as ProposeType,
      title: opts.title ?? '',
      phase: opts.phase !== undefined ? parsePhase(opts.phase) : undefined,
      area: opts.area !== undefined ? parseAreas(opts.area) : undefined,
      agent: opts.agent !== undefined ? AgentNameSchema.parse(opts.agent) : undefined,
      size: opts.size !== undefined ? TicketSizeSchema.parse(opts.size) : undefined,
      priority: opts.priority !== undefined ? TicketPrioritySchema.parse(opts.priority) : undefined,
      body,
    });
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, 'propuesta creada'));
  });

  addJsonOption(
    program.command('approve <id>').description('Aprueba una propuesta (propuesta → backlog)'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const result = await getService().approve(parseTicketId(rawId));
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, 'propuesta aprobada'));
  });

  addJsonOption(
    program
      .command('reject <id>')
      .description('Rechaza una propuesta (propuesta → descartado)')
      .requiredOption('--reason <motivo>', 'Motivo del rechazo'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().reject(parseTicketId(rawId), opts.reason);
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, 'propuesta rechazada'));
  });

  addJsonOption(
    program
      .command('edit <id>')
      .description('Edita campos o spec de un ticket')
      .option('--title <titulo>', 'Nuevo título')
      .option('--type <tipo>', 'Nuevo tipo')
      .option('--phase <N>', 'Nueva fase (0-5 o null)')
      .option('--area <areas>', 'Nuevas áreas separadas por comas')
      .option('--agent <agente>', 'Nuevo agente')
      .option('--size <tamano>', 'Nuevo tamaño')
      .option('--priority <prioridad>', 'Nueva prioridad')
      .option('--deps <ids>', 'Nuevas dependencias separadas por comas (o "none")')
      .option('--parent <id>', 'Nuevo parent (o "null")')
      .option('--branch <rama>', 'Nueva rama (o "null")')
      .option('--pr <numero>', 'Número de PR (o "null")')
      .option('--body-file <fichero>', 'Fichero Markdown con la nueva spec'),
  ).action(async (rawId: string, opts: Record<string, string | undefined>, cmd: Command) => {
    const body = await readBodyFile(opts.bodyFile, callerCwd);
    const result = await getService().edit(parseTicketId(rawId), {
      title: opts.title,
      type: opts.type !== undefined ? TicketTypeSchema.parse(opts.type) : undefined,
      phase: opts.phase !== undefined ? parsePhase(opts.phase) : undefined,
      area: opts.area !== undefined ? parseAreas(opts.area) : undefined,
      agent: opts.agent !== undefined ? AgentNameSchema.parse(opts.agent) : undefined,
      size: opts.size !== undefined ? TicketSizeSchema.parse(opts.size) : undefined,
      priority: opts.priority !== undefined ? TicketPrioritySchema.parse(opts.priority) : undefined,
      deps: opts.deps !== undefined ? parseDeps(opts.deps) : undefined,
      parent:
        opts.parent !== undefined
          ? opts.parent === 'null'
            ? null
            : parseTicketId(opts.parent)
          : undefined,
      branch: opts.branch !== undefined ? (opts.branch === 'null' ? null : opts.branch) : undefined,
      pr:
        opts.pr !== undefined
          ? opts.pr === 'null'
            ? null
            : parsePositiveInt(opts.pr, 'pr')
          : undefined,
      body,
    });
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, 'ticket actualizado'));
  });

  addJsonOption(
    program
      .command('assign <id>')
      .description('Vincula un ticket a un dispatch de Orca (resuelve la sesión con worker-show)')
      .requiredOption('--dispatch <ctx>', 'ID de dispatch de Orca (ctx_...)'),
  ).action(async (rawId: string, opts: { dispatch: string }, cmd: Command) => {
    const result = await getService().assign(parseTicketId(rawId), opts.dispatch);
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, `asignado a ${opts.dispatch}`));
  });

  addJsonOption(
    program
      .command('move <id> <estado>')
      .description('Mueve un ticket a otro estado validando transición, dependencias y rol')
      .option('--reason <motivo>', 'Motivo obligatorio para ciertos estados')
      .option('--pr <numero>', 'Número de PR')
      .option('--branch <rama>', 'Rama asociada'),
  ).action(
    async (
      rawId: string,
      rawStatus: string,
      opts: { reason?: string; pr?: string; branch?: string },
      cmd: Command,
    ) => {
      const toStatus = TicketStatusSchema.parse(rawStatus);
      const result = await getService().move(parseTicketId(rawId), toStatus, {
        reason: opts.reason,
        pr: opts.pr !== undefined ? parsePositiveInt(opts.pr, 'pr') : undefined,
        branch: opts.branch,
      });
      if (isJsonMode(cmd)) {
        printJson({ ok: true, ...result });
        return;
      }
      writeStdout(formatMutationResult(result, `movido a ${toStatus}`));
    },
  );

  addJsonOption(
    program
      .command('start <id>')
      .description('Atajo: listo → en-curso')
      .option('--branch <rama>', 'Rama de trabajo'),
  ).action(async (rawId: string, opts: { branch?: string }, cmd: Command) => {
    const result = await getService().start(parseTicketId(rawId), { branch: opts.branch });
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, 'iniciado'));
  });

  addJsonOption(
    program
      .command('block <id>')
      .description('Atajo: en-curso → bloqueado')
      .requiredOption('--reason <motivo>', 'Motivo del bloqueo'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().block(parseTicketId(rawId), opts.reason);
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, 'bloqueado'));
  });

  addJsonOption(program.command('unblock <id>').description('Atajo: bloqueado → en-curso')).action(
    async (rawId: string, _opts, cmd: Command) => {
      const result = await getService().unblock(parseTicketId(rawId));
      if (isJsonMode(cmd)) {
        printJson({ ok: true, ...result });
        return;
      }
      writeStdout(formatMutationResult(result, 'desbloqueado'));
    },
  );

  addJsonOption(
    program
      .command('review <id>')
      .description('Atajo: en-curso → en-revision')
      .requiredOption('--pr <numero>', 'Número de PR abierto')
      .option('--branch <rama>', 'Rama del PR'),
  ).action(async (rawId: string, opts: { pr: string; branch?: string }, cmd: Command) => {
    const result = await getService().review(
      parseTicketId(rawId),
      parsePositiveInt(opts.pr, 'pr'),
      opts.branch,
    );
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, `en revisión (PR #${opts.pr})`));
  });

  addJsonOption(
    program
      .command('request-changes <id>')
      .description('Atajo: en-revision → en-curso')
      .requiredOption('--reason <motivo>', 'Motivo de los cambios solicitados'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().requestChanges(parseTicketId(rawId), opts.reason);
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, 'cambios solicitados'));
  });

  addJsonOption(
    program
      .command('discard <id>')
      .description('Atajo: → descartado')
      .requiredOption('--reason <motivo>', 'Motivo del descarte'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().discard(parseTicketId(rawId), opts.reason);
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, 'descartado'));
  });

  addJsonOption(
    program
      .command('comment <id>')
      .description('Añade un comentario al ticket')
      .requiredOption('--text <texto>', 'Texto del comentario'),
  ).action(async (rawId: string, opts: { text: string }, cmd: Command) => {
    const result = await getService().comment(parseTicketId(rawId), opts.text);
    if (isJsonMode(cmd)) {
      printJson({ ok: true, ...result });
      return;
    }
    writeStdout(formatMutationResult(result, 'comentario añadido'));
  });
}
