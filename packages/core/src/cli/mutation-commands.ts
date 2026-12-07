import type { Command } from 'commander';
import type { BacklogService } from '../core/service.ts';
import type { MutationResult } from '../core/service-types.ts';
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

function emitMutation(
  result: MutationResult,
  verb: string,
  cmd: Command,
  onAfterWrite?: () => void,
): void {
  onAfterWrite?.();
  if (isJsonMode(cmd)) {
    printJson({ ok: true, ...result });
    return;
  }
  writeStdout(formatMutationResult(result, verb));
}

export function registerMutationCommands(
  program: Command,
  getService: () => BacklogService,
  callerCwd: string,
  onAfterWrite?: () => void,
): void {
  addJsonOption(
    program
      .command('create')
      .description('Crea un ticket nuevo en estado backlog')
      .requiredOption('--title <titulo>', 'Título del ticket')
      .requiredOption('--type <tipo>', 'Tipo: feature|bug|fix|chore|docs|spike')
      .option('--phase <N>', 'Id de fase (entero declarado en backlog.yaml) o null')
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
      area: opts.area !== undefined ? await parseAreas(opts.area, getService) : [],
      agent: opts.agent !== undefined ? AgentNameSchema.parse(opts.agent) : 'agy',
      size: opts.size !== undefined ? TicketSizeSchema.parse(opts.size) : 'M',
      priority: opts.priority !== undefined ? TicketPrioritySchema.parse(opts.priority) : 'media',
      deps: opts.deps !== undefined ? await parseDeps(opts.deps, getService) : [],
      parent: opts.parent !== undefined ? await parseTicketId(opts.parent, getService) : null,
      branch: opts.branch ?? null,
      body,
    });
    emitMutation(result, 'ticket creado', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('propose')
      .description('Propone un ticket nuevo desde un ticket existente')
      .requiredOption('--parent <id>', 'Ticket padre del que nace la propuesta')
      .requiredOption('--type <tipo>', 'Tipo: feature|bug|fix|chore|docs')
      .requiredOption('--title <titulo>', 'Título de la propuesta')
      .option('--phase <N>', 'Id de fase (entero declarado en backlog.yaml) o null')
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
      parent: await parseTicketId(opts.parent ?? '', getService),
      type: rawType as ProposeType,
      title: opts.title ?? '',
      phase: opts.phase !== undefined ? parsePhase(opts.phase) : undefined,
      area: opts.area !== undefined ? await parseAreas(opts.area, getService) : undefined,
      agent: opts.agent !== undefined ? AgentNameSchema.parse(opts.agent) : undefined,
      size: opts.size !== undefined ? TicketSizeSchema.parse(opts.size) : undefined,
      priority: opts.priority !== undefined ? TicketPrioritySchema.parse(opts.priority) : undefined,
      body,
    });
    emitMutation(result, 'propuesta creada', cmd, onAfterWrite);
  });

  addJsonOption(
    program.command('approve <id>').description('Aprueba una propuesta (proposed → backlog)'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const result = await getService().approve(await parseTicketId(rawId, getService));
    emitMutation(result, 'propuesta aprobada', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('reject <id>')
      .description('Rechaza una propuesta (proposed → discarded)')
      .requiredOption('--reason <motivo>', 'Motivo del rechazo'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().reject(await parseTicketId(rawId, getService), opts.reason);
    emitMutation(result, 'propuesta rechazada', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('edit <id>')
      .description('Edita campos o spec de un ticket')
      .option('--title <titulo>', 'Nuevo título')
      .option('--type <tipo>', 'Nuevo tipo')
      .option('--phase <N>', 'Nueva fase (id declarado en backlog.yaml o null)')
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
    const result = await getService().edit(await parseTicketId(rawId, getService), {
      title: opts.title,
      type: opts.type !== undefined ? TicketTypeSchema.parse(opts.type) : undefined,
      phase: opts.phase !== undefined ? parsePhase(opts.phase) : undefined,
      area: opts.area !== undefined ? await parseAreas(opts.area, getService) : undefined,
      agent: opts.agent !== undefined ? AgentNameSchema.parse(opts.agent) : undefined,
      size: opts.size !== undefined ? TicketSizeSchema.parse(opts.size) : undefined,
      priority: opts.priority !== undefined ? TicketPrioritySchema.parse(opts.priority) : undefined,
      deps: opts.deps !== undefined ? await parseDeps(opts.deps, getService) : undefined,
      parent:
        opts.parent !== undefined
          ? opts.parent === 'null'
            ? null
            : await parseTicketId(opts.parent, getService)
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
    emitMutation(result, 'ticket actualizado', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('assign <id>')
      .description('Vincula un ticket a un dispatch de Orca (resuelve la sesión con worker-show)')
      .requiredOption('--dispatch <ctx>', 'ID de dispatch de Orca (ctx_...)'),
  ).action(async (rawId: string, opts: { dispatch: string }, cmd: Command) => {
    const result = await getService().assign(await parseTicketId(rawId, getService), opts.dispatch);
    emitMutation(result, `asignado a ${opts.dispatch}`, cmd, onAfterWrite);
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
      const result = await getService().move(await parseTicketId(rawId, getService), toStatus, {
        reason: opts.reason,
        pr: opts.pr !== undefined ? parsePositiveInt(opts.pr, 'pr') : undefined,
        branch: opts.branch,
      });
      emitMutation(result, `movido a ${toStatus}`, cmd, onAfterWrite);
    },
  );

  addJsonOption(
    program
      .command('start <id>')
      .description('Atajo: ready → planning')
      .option('--branch <rama>', 'Rama de trabajo'),
  ).action(async (rawId: string, opts: { branch?: string }, cmd: Command) => {
    const result = await getService().start(await parseTicketId(rawId, getService), {
      branch: opts.branch,
    });
    emitMutation(result, 'iniciado (planning)', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('plan-submit <id>')
      .description('Atajo: planning → plan-review (L/XL) o → in-progress (S/M)'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const result = await getService().planSubmit(await parseTicketId(rawId, getService));
    emitMutation(result, 'plan enviado', cmd, onAfterWrite);
  });

  addJsonOption(
    program.command('plan-approve <id>').description('Atajo: plan-review → in-progress'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const result = await getService().planApprove(await parseTicketId(rawId, getService));
    emitMutation(result, 'plan aprobado', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('plan-reject <id>')
      .description('Atajo: plan-review → planning')
      .requiredOption('--reason <motivo>', 'Motivo del rechazo del plan'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().planReject(
      await parseTicketId(rawId, getService),
      opts.reason,
    );
    emitMutation(result, 'plan rechazado', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('block <id>')
      .description('Atajo: in-progress → blocked')
      .requiredOption('--reason <motivo>', 'Motivo del bloqueo'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().block(await parseTicketId(rawId, getService), opts.reason);
    emitMutation(result, 'bloqueado', cmd, onAfterWrite);
  });

  addJsonOption(program.command('unblock <id>').description('Atajo: blocked → in-progress')).action(
    async (rawId: string, _opts, cmd: Command) => {
      const result = await getService().unblock(await parseTicketId(rawId, getService));
      emitMutation(result, 'desbloqueado', cmd, onAfterWrite);
    },
  );

  addJsonOption(
    program
      .command('review <id>')
      .description('Atajo: in-progress → in-review')
      .requiredOption('--pr <numero>', 'Número de PR abierto')
      .option('--branch <rama>', 'Rama del PR'),
  ).action(async (rawId: string, opts: { pr: string; branch?: string }, cmd: Command) => {
    const result = await getService().review(
      await parseTicketId(rawId, getService),
      parsePositiveInt(opts.pr, 'pr'),
      opts.branch,
    );
    emitMutation(result, `en revisión (PR #${opts.pr})`, cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('request-changes <id>')
      .description('Atajo: in-review → in-progress')
      .requiredOption('--reason <motivo>', 'Motivo de los cambios solicitados'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().requestChanges(
      await parseTicketId(rawId, getService),
      opts.reason,
    );
    emitMutation(result, 'cambios solicitados', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('discard <id>')
      .description('Atajo: → discarded')
      .requiredOption('--reason <motivo>', 'Motivo del descarte'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().discard(await parseTicketId(rawId, getService), opts.reason);
    emitMutation(result, 'descartado', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('comment <id>')
      .description('Añade un comentario al ticket')
      .requiredOption('--text <texto>', 'Texto del comentario'),
  ).action(async (rawId: string, opts: { text: string }, cmd: Command) => {
    const result = await getService().comment(await parseTicketId(rawId, getService), opts.text);
    emitMutation(result, 'comentario añadido', cmd, onAfterWrite);
  });
}
