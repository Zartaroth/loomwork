import type { Command } from 'commander';
import { BacklogError, type BacklogService } from '@loomwork/core';
import { addJsonOption, parsePositiveInt, parseTicketId, readBodyFile } from '../lib/index.ts';
import { emitMutation } from './ticket-mutation-commands.ts';

export function registerTicketWorkflowCommands(
  program: Command,
  getService: () => BacklogService,
  callerCwd: string,
  onAfterWrite?: () => void,
): void {
  addJsonOption(
    program
      .command('start <id>')
      .description('Atajo: ready → planning')
      .option('--branch <branch>', 'Working branch')
      .option('--force', 'Owner only: start above the WIP limit (recorded in history)'),
  ).action(async (rawId: string, opts: { branch?: string; force?: boolean }, cmd: Command) => {
    const result = await getService().start(await parseTicketId(rawId, getService), {
      branch: opts.branch,
      force: opts.force === true ? true : undefined,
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
      .requiredOption('--reason <reason>', 'Reason for rejecting the plan'),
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
      .requiredOption('--reason <reason>', 'Reason for blocking'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().block(await parseTicketId(rawId, getService), opts.reason);
    emitMutation(result, 'blocked', cmd, onAfterWrite);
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
      .requiredOption('--pr <number>', 'Open PR number')
      .option('--branch <branch>', 'PR branch'),
  ).action(async (rawId: string, opts: { pr: string; branch?: string }, cmd: Command) => {
    const result = await getService().review(
      await parseTicketId(rawId, getService),
      parsePositiveInt(opts.pr, 'pr'),
      opts.branch,
    );
    emitMutation(result, `in review (PR #${opts.pr})`, cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('request-changes <id>')
      .description('Atajo: in-review → in-progress')
      .requiredOption('--reason <reason>', 'Reason for the requested changes'),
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
      .requiredOption('--reason <reason>', 'Reason for discarding'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().discard(await parseTicketId(rawId, getService), opts.reason);
    emitMutation(result, 'discarded', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('plan <id>')
      .description('Write or replace the Plan section of a ticket')
      .requiredOption('--file <file>', 'Markdown file with the plan'),
  ).action(async (rawId: string, opts: { file: string }, cmd: Command) => {
    const content = (await readBodyFile(opts.file, callerCwd)) ?? '';
    const result = await getService().plan(await parseTicketId(rawId, getService), content);
    emitMutation(result, 'plan actualizado', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('task <id> <tn>')
      .description('Check or uncheck a task of the Plan (T1, T2, ...)')
      .option('--done', 'Mark task as done')
      .option('--undone', 'Mark task as pending'),
  ).action(
    async (
      rawId: string,
      taskId: string,
      opts: { done?: boolean; undone?: boolean },
      cmd: Command,
    ) => {
      const done = Boolean(opts.done);
      const undone = Boolean(opts.undone);
      if (done === undone) {
        throw new BacklogError(
          'VALIDATION_ERROR',
          'You must give exactly one option: --done or --undone.',
        );
      }
      const result = await getService().task(await parseTicketId(rawId, getService), taskId, {
        done,
      });
      emitMutation(result, `task ${taskId} ${done ? 'done' : 'pending'}`, cmd, onAfterWrite);
    },
  );

  addJsonOption(
    program
      .command('log <id>')
      .description('Add an entry to the Log section of the ticket')
      .requiredOption('--text <text>', 'Text of the log entry'),
  ).action(async (rawId: string, opts: { text: string }, cmd: Command) => {
    const result = await getService().log(await parseTicketId(rawId, getService), opts.text);
    emitMutation(result, 'log entry added', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('report <id>')
      .description('Write or replace the Report section of a ticket')
      .requiredOption('--file <file>', 'Markdown file with the report'),
  ).action(async (rawId: string, opts: { file: string }, cmd: Command) => {
    const content = (await readBodyFile(opts.file, callerCwd)) ?? '';
    const result = await getService().report(await parseTicketId(rawId, getService), content);
    emitMutation(result, 'reporte actualizado', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('comment <id>')
      .description('Log alias: add an entry to the Log of the ticket')
      .requiredOption('--text <text>', 'Comment text'),
  ).action(async (rawId: string, opts: { text: string }, cmd: Command) => {
    const result = await getService().log(await parseTicketId(rawId, getService), opts.text);
    emitMutation(result, 'log entry added', cmd, onAfterWrite);
  });
}
