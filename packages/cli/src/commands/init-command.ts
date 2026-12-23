import type { Command } from 'commander';
import type { BacklogService } from '@loomwork/core';
import type { GitHubPort } from '@loomwork/github';
import { printJson, formatInitResult, writeStderr, writeStdout } from '../format/index.ts';
import {
  InstallerCancelledError,
  createClackPort,
  createRealDetectEnv,
  createGithubPort,
  createOrcaPort,
  createYesPort,
  requiredNodeRange,
  runInstaller,
} from '../installer/index.ts';
import { addJsonOption, isJsonMode, readPhasesFile, readRosterFile } from '../lib/index.ts';
import { resolveRepoRoot } from './agents/context.ts';

const BACKLOG_ONLY_NOTE =
  'Only the backlog was initialized. Run `loomwork init --yes` for the full install (docs, agent files, .gitignore).';

interface InitFlags {
  name?: string;
  prefix?: string;
  language?: string;
  areas?: string;
  phases?: string;
  roster?: string;
  yes?: boolean;
  mode?: string;
  tools?: string;
  goal?: string;
  base?: string;
  importIssues?: boolean;
  backlogOnly?: boolean;
  /** `--no-automation` gives false. */
  automation?: boolean;
  /** `--no-github` gives false. */
  github?: boolean;
}

export interface InitCommandOptions {
  readonly env: NodeJS.ProcessEnv;
  /** Whether prompts can be shown. Defaults to stdin and stdout being terminals. */
  readonly isTty?: () => boolean;
  /** Enables `sync --init` in the installer. Without it GitHub is only reported. */
  readonly getGitHub?: () => GitHubPort;
}

function missingGitHub(): GitHubPort {
  throw new Error('GitHub is not available in this build.');
}

function splitList(raw: string | undefined): string[] | undefined {
  return raw
    ?.split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

async function runBacklogOnly(
  flags: InitFlags,
  getService: () => BacklogService,
  callerCwd: string,
  json: boolean,
  explain: boolean,
): Promise<void> {
  const res = await getService().init({
    name: flags.name,
    prefix: flags.prefix,
    language: flags.language,
    areas: splitList(flags.areas),
    phases: flags.phases !== undefined ? await readPhasesFile(flags.phases, callerCwd) : undefined,
    roster: flags.roster !== undefined ? await readRosterFile(flags.roster, callerCwd) : undefined,
  });
  if (json) {
    printJson({ ok: true, result: res });
    return;
  }
  writeStdout(formatInitResult(res));
  if (explain) {
    writeStderr(BACKLOG_ONLY_NOTE);
  }
}

async function runGuided(
  flags: InitFlags,
  getService: () => BacklogService,
  callerCwd: string,
  json: boolean,
  options: InitCommandOptions,
): Promise<void> {
  if (flags.areas !== undefined || flags.roster !== undefined) {
    writeStderr('! --areas and --roster only apply with --backlog-only.');
    process.exitCode = 1;
    return;
  }
  const root = resolveRepoRoot(callerCwd);
  try {
    const state = await runInstaller({
      detectEnv: createRealDetectEnv(root, options.env),
      nodeRange: requiredNodeRange(),
      flags: {
        yes: flags.yes === true,
        mode: flags.mode,
        name: flags.name,
        prefix: flags.prefix,
        language: flags.language,
        tools: splitList(flags.tools),
        goal: flags.goal,
        phases: flags.phases,
        base: flags.base,
        importIssues: flags.importIssues,
        automation: flags.automation,
        github: flags.github,
      },
      io: {
        prompts: flags.yes === true ? createYesPort() : createClackPort(),
        out: json ? () => undefined : writeStdout,
        backlog: { init: (initOptions) => getService().init(initOptions) },
        tickets: {
          create: async (input) => ({
            id: (await getService().create(input)).ticket.frontmatter.id,
          }),
          propose: async (input) => ({
            id: (await getService().propose(input)).ticket.frontmatter.id,
          }),
        },
        orca: createOrcaPort(),
        github: createGithubPort({
          getService,
          getGitHub: options.getGitHub ?? missingGitHub,
          env: options.env,
          root,
        }),
      },
    });
    if (json) {
      printJson({
        ok: state.stopped === undefined,
        stopped: state.stopped ?? null,
        summary: state.summary,
      });
    }
    process.exitCode = state.stopped === undefined ? 0 : 1;
  } catch (error) {
    if (error instanceof InstallerCancelledError) {
      process.exitCode = 130;
      return;
    }
    throw error;
  }
}

/**
 * `init`: the guided installer in a terminal, the same flow without prompts with `--yes`, and
 * the old backlog-only behaviour with `--backlog-only` or when there is no terminal to ask in.
 */
export function registerInitCommand(
  program: Command,
  getService: () => BacklogService,
  callerCwd: string,
  options: InitCommandOptions,
): void {
  const isTty =
    options.isTty ?? (() => process.stdin.isTTY === true && process.stdout.isTTY === true);
  addJsonOption(
    program
      .command('init')
      .description(
        'Guided installer: backlog, docs, agent files and .gitignore (--yes skips the prompts; --backlog-only only creates the backlog)',
      )
      .option('--yes', 'Run the installer without prompts, using flags and defaults')
      .option(
        '--backlog-only',
        'Only create the loomwork branch, the .loomwork/ worktree and loomwork.yaml',
      )
      .option(
        '--mode <mode>',
        'Install mode: new, base or adopt (with --yes: adopt if the repository already has files, else new)',
      )
      .option(
        '--base <git-url|path>',
        'From a base: the repository or folder to copy (implies --mode base)',
      )
      .option('--goal <text>', 'New mode: one paragraph about what the project is for')
      .option(
        '--import-issues',
        'Base and adopt: import the open GitHub issues as proposed tickets (an approved import gets its GitHub title prefixed with [ID])',
      )
      .option(
        '--tools <list>',
        'AI tools separated by commas (claude,codex,antigravity,cursor,copilot,windsurf,aider,zed)',
      )
      .option('--no-automation', 'Do not create the Orca sync automation')
      .option('--no-github', 'Do not set up GitHub Projects')
      .option('--name <name>', 'Project name (default: the repository folder)')
      .option('--prefix <PREFIX>', 'Ticket id prefix, e.g. LW (default: derived from the name)')
      .option('--language <language>', 'BCP 47 language tag (default en)')
      .option('--areas <areas>', 'With --backlog-only: allowed areas separated by commas')
      .option(
        '--phases <list|file.yaml>',
        'New mode: phase names separated by commas. With --backlog-only: a YAML file with the phases',
      )
      .option('--roster <file.yaml>', 'With --backlog-only: YAML file with the roster'),
  ).action(async (flags: InitFlags, cmd: Command) => {
    const json = isJsonMode(cmd);
    if (flags.backlogOnly === true) {
      await runBacklogOnly(flags, getService, callerCwd, json, false);
    } else if (flags.yes === true || isTty()) {
      await runGuided(flags, getService, callerCwd, json, options);
    } else {
      await runBacklogOnly(flags, getService, callerCwd, json, true);
    }
  });
}
