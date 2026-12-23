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
      .description('Shortcut: ready → planning')
      .option('--branch <branch>', 'Working branch')
      .option('--force', 'Owner only: start above the WIP limit (recorded in history)'),
  ).action(async (rawId: string, opts: { branch?: string; force?: boolean }, cmd: Command) => {
    const result = await getService().start(await parseTicketId(rawId, getService), {
      branch: opts.branch,
      force: opts.force === true ? true : undefined,
    });
    emitMutation(result, 'started (planning)', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('plan-submit <id>')
      .description('Shortcut: planning → plan-review (L/XL) or → in-progress (S/M)'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const result = await getService().planSubmit(await parseTicketId(rawId, getService));
    emitMutation(result, 'plan submitted', cmd, onAfterWrite);
  });

  addJsonOption(
    program.command('plan-approve <id>').description('Shortcut: plan-review → in-progress'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const result = await getService().planApprove(await parseTicketId(rawId, getService));
    emitMutation(result, 'plan approved', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('plan-reject <id>')
      .description('Shortcut: plan-review → planning')
      .requiredOption('--reason <reason>', 'Reason for rejecting the plan'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().planReject(
      await parseTicketId(rawId, getService),
      opts.reason,
    );
    emitMutation(result, 'plan rejected', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('block <id>')
      .description('Shortcut: in-progress → blocked')
      .requiredOption('--reason <reason>', 'Reason for blocking'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().block(await parseTicketId(rawId, getService), opts.reason);
    emitMutation(result, 'blocked', cmd, onAfterWrite);
  });

  addJsonOption(
    program.command('unblock <id>').description('Shortcut: blocked → in-progress'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const result = await getService().unblock(await parseTicketId(rawId, getService));
    emitMutation(result, 'unblocked', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('review <id>')
      .description('Shortcut: in-progress → in-review')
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
      .description('Shortcut: in-review → in-progress')
      .requiredOption('--reason <reason>', 'Reason for the requested changes'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().requestChanges(
      await parseTicketId(rawId, getService),
      opts.reason,
    );
    emitMutation(result, 'changes requested', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('discard <id>')
      .description('Shortcut: → discarded')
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
    emitMutation(result, 'plan updated', cmd, onAfterWrite);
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
    emitMutation(result, 'report updated', cmd, onAfterWrite);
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
