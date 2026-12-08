import path from 'node:path';
import type { Command } from 'commander';
import type { BacklogService, MutationResult, ProposeType } from '@loomwork/core';
import {
  BacklogError,
  PROPOSE_TYPES,
  TicketPrioritySchema,
  TicketRoleSchema,
  TicketSizeSchema,
  TicketStatusSchema,
  TicketTypeSchema,
} from '@loomwork/core';
import { formatMutationResult, printJson, writeStdout } from '../format/index.ts';
import {
  addJsonOption,
  isJsonMode,
  parseAreas,
  parseDeps,
  parseEpicId,
  parseNullableEpicId,
  parsePhase,
  parsePositiveInt,
  parseTicketId,
  readBodyFile,
} from '../lib/index.ts';

export function emitMutation(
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

async function resolveSpecFileContent(
  opts: Record<string, string | undefined>,
  callerCwd: string,
): Promise<string | undefined> {
  if (opts.specFile !== undefined && opts.bodyFile !== undefined) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      'Use only one option between --spec-file and --body-file.',
    );
  }
  return readBodyFile(opts.specFile ?? opts.bodyFile, callerCwd);
}

function parseCriticalOption(raw: string): boolean {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new BacklogError(
    'VALIDATION_ERROR',
    `Invalid value for --critical: "${raw}". Use true or false.`,
  );
}

function parseNullableCriticalOption(raw: string): boolean | null {
  if (raw === 'null') return null;
  return parseCriticalOption(raw);
}

export function registerTicketMutationCommands(
  program: Command,
  getService: () => BacklogService,
  callerCwd: string,
  onAfterWrite?: () => void,
): void {
  addJsonOption(
    program
      .command('create')
      .description('Create a new ticket in status backlog')
      .requiredOption('--title <title>', 'Ticket title')
      .requiredOption('--type <type>', 'Tipo: feature|bug|fix|chore|docs|spike')
      .option('--epic <epic>', 'Associated epic (EPIC-<nn>)')
      .option('--phase <N>', 'Phase id (integer declared in backlog.yaml) or null')
      .option('--area <areas>', 'Areas separated by commas')
      .option('--critical <bool>', 'Explicit criticality (true|false)')
      .option('--role <role>', 'Assigned role (roster key or owner)')
      .option('--size <size>', 'Size (S|M|L|XL)')
      .option('--priority <priority>', 'Prioridad (alta|media|baja)')
      .option('--deps <ids>', 'Dependencies separated by commas')
      .option('--parent <id>', 'Ticket parent')
      .option('--branch <branch>', 'Associated branch')
      .option('--spec-file <file>', 'Markdown file with the spec')
      .option('--body-file <file>', 'Alias of --spec-file'),
  ).action(async (opts: Record<string, string | undefined>, cmd: Command) => {
    const spec = await resolveSpecFileContent(opts, callerCwd);
    const result = await getService().create({
      title: opts.title ?? '',
      type: TicketTypeSchema.parse(opts.type),
      epic: opts.epic !== undefined ? parseEpicId(opts.epic) : undefined,
      phase: opts.phase !== undefined ? parsePhase(opts.phase) : null,
      area: opts.area !== undefined ? await parseAreas(opts.area, getService) : [],
      critical: opts.critical !== undefined ? parseCriticalOption(opts.critical) : undefined,
      role: opts.role !== undefined ? TicketRoleSchema.parse(opts.role) : undefined,
      size: opts.size !== undefined ? TicketSizeSchema.parse(opts.size) : 'M',
      priority: opts.priority !== undefined ? TicketPrioritySchema.parse(opts.priority) : 'media',
      deps: opts.deps !== undefined ? await parseDeps(opts.deps, getService) : [],
      parent: opts.parent !== undefined ? await parseTicketId(opts.parent, getService) : null,
      branch: opts.branch ?? null,
      spec,
    });
    emitMutation(result, 'ticket created', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('propose')
      .description('Propose a new ticket from an existing ticket')
      .requiredOption('--parent <id>', 'Parent ticket the proposal comes from')
      .requiredOption('--type <type>', 'Tipo: feature|bug|fix|chore|docs')
      .requiredOption('--title <title>', 'Proposal title')
      .option('--epic <epic>', 'Associated epic (owner/orchestrator only)')
      .option('--phase <N>', 'Phase id (integer declared in backlog.yaml) or null')
      .option('--area <areas>', 'Areas separated by commas')
      .option('--critical <bool>', 'Explicit criticality (true|false)')
      .option('--role <role>', 'Suggested role (roster key or owner)')
      .option('--size <size>', 'Size (S|M|L|XL)')
      .option('--priority <priority>', 'Prioridad (alta|media|baja)')
      .option('--spec-file <file>', 'Markdown file with the spec')
      .option('--body-file <file>', 'Alias of --spec-file'),
  ).action(async (opts: Record<string, string | undefined>, cmd: Command) => {
    const rawType = opts.type ?? '';
    if (!PROPOSE_TYPES.includes(rawType as ProposeType)) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Invalid type for propose: "${rawType}". Allowed: ${PROPOSE_TYPES.join(', ')}.`,
      );
    }
    const spec = await resolveSpecFileContent(opts, callerCwd);
    const result = await getService().propose({
      parent: await parseTicketId(opts.parent ?? '', getService),
      type: rawType as ProposeType,
      title: opts.title ?? '',
      epic: opts.epic !== undefined ? parseNullableEpicId(opts.epic) : undefined,
      phase: opts.phase !== undefined ? parsePhase(opts.phase) : undefined,
      area: opts.area !== undefined ? await parseAreas(opts.area, getService) : undefined,
      critical: opts.critical !== undefined ? parseCriticalOption(opts.critical) : undefined,
      role: opts.role !== undefined ? TicketRoleSchema.parse(opts.role) : undefined,
      size: opts.size !== undefined ? TicketSizeSchema.parse(opts.size) : undefined,
      priority: opts.priority !== undefined ? TicketPrioritySchema.parse(opts.priority) : undefined,
      spec,
    });
    emitMutation(result, 'proposal created', cmd, onAfterWrite);
  });

  addJsonOption(
    program.command('approve <id>').description('Approve a proposal (proposed → backlog)'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const result = await getService().approve(await parseTicketId(rawId, getService));
    emitMutation(result, 'proposal approved', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('reject <id>')
      .description('Reject a proposal (proposed → discarded)')
      .requiredOption('--reason <reason>', 'Reason for rejecting'),
  ).action(async (rawId: string, opts: { reason: string }, cmd: Command) => {
    const result = await getService().reject(await parseTicketId(rawId, getService), opts.reason);
    emitMutation(result, 'proposal rejected', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('edit <id>')
      .description('Edit fields or the spec of a ticket')
      .option('--title <title>', 'New title')
      .option('--type <type>', 'New type')
      .option('--epic <epic>', 'New epic (EPIC-<nn> or "none")')
      .option('--phase <N>', 'New phase (id declared in backlog.yaml or null)')
      .option('--area <areas>', 'New areas separated by commas')
      .option('--critical <bool>', 'Explicit criticality (true|false|null)')
      .option('--role <role>', 'New assigned role')
      .option('--size <size>', 'New size')
      .option('--priority <priority>', 'New priority')
      .option('--deps <ids>', 'New dependencies separated by commas (or "none")')
      .option('--parent <id>', 'New parent (or "null")')
      .option('--branch <branch>', 'New branch (or "null")')
      .option('--pr <number>', 'PR number (or "null")')
      .option('--spec-file <file>', 'Markdown file with the new spec')
      .option('--body-file <file>', 'Alias of --spec-file'),
  ).action(async (rawId: string, opts: Record<string, string | undefined>, cmd: Command) => {
    const spec = await resolveSpecFileContent(opts, callerCwd);
    const result = await getService().edit(await parseTicketId(rawId, getService), {
      title: opts.title,
      type: opts.type !== undefined ? TicketTypeSchema.parse(opts.type) : undefined,
      epic: opts.epic !== undefined ? parseNullableEpicId(opts.epic) : undefined,
      phase: opts.phase !== undefined ? parsePhase(opts.phase) : undefined,
      area: opts.area !== undefined ? await parseAreas(opts.area, getService) : undefined,
      critical:
        opts.critical !== undefined ? parseNullableCriticalOption(opts.critical) : undefined,
      role: opts.role !== undefined ? TicketRoleSchema.parse(opts.role) : undefined,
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
      spec,
    });
    emitMutation(result, 'ticket actualizado', cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('assign <id>')
      .description(
        'Link a ticket to an Orca dispatch (resolves session and worktree with worker-show)',
      )
      .requiredOption('--dispatch <ctx>', 'Orca dispatch ID (ctx_...)')
      .option('--worktree <path>', 'Path of the worktree assigned to the worker'),
  ).action(async (rawId: string, opts: { dispatch: string; worktree?: string }, cmd: Command) => {
    const worktree =
      opts.worktree !== undefined ? path.resolve(callerCwd, opts.worktree) : undefined;
    const result = await getService().assign(
      await parseTicketId(rawId, getService),
      opts.dispatch,
      undefined,
      worktree,
    );
    emitMutation(result, `assigned to ${opts.dispatch}`, cmd, onAfterWrite);
  });

  addJsonOption(
    program
      .command('move <id> <status>')
      .description(
        'Move a ticket to another status, validating the transition, dependencies and role',
      )
      .option('--reason <reason>', 'Reason required for some statuses')
      .option('--pr <number>', 'PR number')
      .option('--branch <branch>', 'Associated branch')
      .option('--force', 'Owner only: start above the WIP limit (recorded in history)'),
  ).action(
    async (
      rawId: string,
      rawStatus: string,
      opts: { reason?: string; pr?: string; branch?: string; force?: boolean },
      cmd: Command,
    ) => {
      const toStatus = TicketStatusSchema.parse(rawStatus);
      const result = await getService().move(await parseTicketId(rawId, getService), toStatus, {
        reason: opts.reason,
        pr: opts.pr !== undefined ? parsePositiveInt(opts.pr, 'pr') : undefined,
        branch: opts.branch,
        force: opts.force === true ? true : undefined,
      });
      emitMutation(result, `moved to ${toStatus}`, cmd, onAfterWrite);
    },
  );
}
