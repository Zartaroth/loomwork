import type { Command } from 'commander';
import type { BacklogService } from '@loomwork/core';
import { TicketRoleSchema, TicketStatusSchema, evaluateTicketCriticality } from '@loomwork/core';
import { runGithubSync, runGithubSyncInit, type GitHubPort } from '@loomwork/github';
import {
  formatBoard,
  formatCheck,
  formatDorReport,
  formatInitResult,
  formatMigrateSummary,
  formatSyncInitResult,
  formatSyncResult,
  formatTicketDetail,
  formatTicketRow,
  formatWhoami,
  printJson,
  writeStdout,
} from '../format/index.ts';
import {
  addJsonOption,
  isJsonMode,
  parseArea,
  parseEpicId,
  parsePhase,
  parseTicketId,
  readPhasesFile,
  readRosterFile,
} from '../lib/index.ts';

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
        'Create the loomwork orphan branch, the .loomwork/ worktree and the loomwork.yaml v2 configuration',
      )
      .option('--name <name>', 'Project name (default: the repository folder)')
      .option('--prefix <PREFIX>', 'Ticket id prefix, e.g. LW (default: derived from the name)')
      .option('--language <language>', 'BCP 47 language tag (default en)')
      .option('--areas <areas>', 'Allowed areas separated by commas (default core,docs,repo)')
      .option(
        '--phases <file.yaml>',
        'YAML file with the list of phases { id, name, description } (default: only 0 · Backlog)',
      )
      .option(
        '--roster <file.yaml>',
        'YAML file with the roster { orchestrator, builder, solver, runner }',
      ),
  ).action(async (opts: Record<string, string | undefined>, cmd: Command) => {
    const res = await getService().init({
      name: opts.name,
      prefix: opts.prefix,
      language: opts.language,
      areas: opts.areas
        ?.split(',')
        .map((a) => a.trim())
        .filter(Boolean),
      phases: opts.phases !== undefined ? await readPhasesFile(opts.phases, callerCwd) : undefined,
      roster: opts.roster !== undefined ? await readRosterFile(opts.roster, callerCwd) : undefined,
    });
    if (isJsonMode(cmd)) {
      printJson({ ok: true, result: res });
      return;
    }
    writeStdout(formatInitResult(res));
  });

  addJsonOption(
    program
      .command('migrate')
      .description('Migrate the backlog storage and schema idempotently')
      .option('--dry-run', 'Show the plan and the diff without writing changes')
      .option('--language <language>', 'Project BCP 47 language when migrating (default en)'),
  ).action(async (opts: { dryRun?: boolean; language?: string }, cmd: Command) => {
    const res = await getService().migrate({
      dryRun: Boolean(opts.dryRun),
      language: opts.language,
    });
    if (isJsonMode(cmd)) {
      printJson({ ok: true, result: res });
      return;
    }
    writeStdout(formatMigrateSummary(res));
  });

  addJsonOption(
    program
      .command('whoami')
      .description('Show which role the core infers for whoever runs the command'),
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
      .description('List the backlog tickets with optional filters')
      .option('--epic <epic>', 'Filter by epic (EPIC-<nn>)')
      .option('--phase <N>', 'Filter by phase (phase id or null)')
      .option('--status <status>', 'Filter by status')
      .option('--role <role>', 'Filter by role')
      .option('--area <area>', 'Filter by area')
      .option('--mine', 'Show only my tickets'),
  ).action(async (opts: Record<string, unknown>, cmd: Command) => {
    const tickets = await getService().list({
      epic: typeof opts.epic === 'string' ? parseEpicId(opts.epic) : undefined,
      phase: typeof opts.phase === 'string' ? parsePhase(opts.phase) : undefined,
      status: typeof opts.status === 'string' ? TicketStatusSchema.parse(opts.status) : undefined,
      role: typeof opts.role === 'string' ? TicketRoleSchema.parse(opts.role) : undefined,
      area: typeof opts.area === 'string' ? await parseArea(opts.area, getService) : undefined,
      mine: Boolean(opts.mine),
    });
    if (isJsonMode(cmd)) {
      printJson({ ok: true, tickets });
      return;
    }
    if (tickets.length === 0) {
      writeStdout('No tickets match the filter.');
      return;
    }
    for (const ticket of tickets) {
      writeStdout(formatTicketRow(ticket));
    }
  });

  addJsonOption(
    program.command('show <id>').description('Show the full ticket with its spec and history'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const service = getService();
    const id = await parseTicketId(rawId, getService);
    const [ticket, config] = await Promise.all([service.show(id), service.getConfig()]);
    const epicSummary = ticket.frontmatter.epic
      ? await service.resolveEpicSummary(ticket.frontmatter.epic)
      : null;
    const criticality = evaluateTicketCriticality(ticket.frontmatter, config);
    if (isJsonMode(cmd)) {
      printJson({
        ok: true,
        ticket,
        critical: criticality.critical,
        ...(epicSummary ? { epic: epicSummary } : {}),
      });
      return;
    }
    writeStdout(formatTicketDetail(ticket, epicSummary, criticality, config.project.language));
  });

  addJsonOption(
    program
      .command('dor <id>')
      .description('Prints the Definition of Ready checklist of a ticket without moving it'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const report = await getService().dor(await parseTicketId(rawId, getService));
    if (isJsonMode(cmd)) {
      printJson({ ok: true, dor: report });
      return;
    }
    writeStdout(formatDorReport(report));
  });

  addJsonOption(
    program.command('check').description('Validate schema, dependencies, cycles and history'),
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
      .description('Show the column summary in the terminal')
      .option('--phase <N>', 'Filter by phase (phase id or null)'),
  ).action(async (opts: { phase?: string }, cmd: Command) => {
    const summary = await getService().board(
      opts.phase !== undefined ? parsePhase(opts.phase) : undefined,
    );
    if (isJsonMode(cmd)) {
      printJson({ ok: true, board: summary });
      return;
    }
    writeStdout(formatBoard(summary, (await getService().getConfig()).project.language));
  });

  addJsonOption(
    program
      .command('sync')
      .description('Sync the backlog with GitHub Projects (read-only mirror)')
      .option('--dry-run', 'Simulate the sync without writing to GitHub or the backlog')
      .option('--init', 'Initialize the Project v2, fields, labels and milestones idempotently')
      .option('--quiet', 'Suppress standard output if the sync finishes without errors')
      .option('--owner <owner>', 'Owner of the repository/Project on GitHub')
      .option('--repo <repo>', 'Repository name on GitHub'),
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
