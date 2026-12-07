#!/usr/bin/env tsx
import { Command } from 'commander';
import { ZodError } from 'zod';
import { BacklogService } from '../core/service.ts';
import { BacklogError } from '../domain/errors.ts';
import { FetchGitHubAdapter } from '../github/github-adapter.ts';
import type { GitHubPort } from '../github/port.ts';
import { addJsonOption, registerCommands } from './commands.ts';
import { printJson, writeStderr } from './formatters.ts';

function wantsJsonFromArgv(argv: readonly string[]): boolean {
  return argv.includes('--json');
}

function formatErrorMessage(error: unknown): { code: string; message: string } {
  if (error instanceof BacklogError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof ZodError) {
    const detail = error.issues
      .map((issue) => `${issue.path.join('.') || 'valor'}: ${issue.message}`)
      .join('; ');
    return { code: 'VALIDATION_ERROR', message: `Valor inválido: ${detail}` };
  }
  if (error instanceof Error) {
    return { code: 'UNEXPECTED_ERROR', message: error.message };
  }
  return { code: 'UNEXPECTED_ERROR', message: String(error) };
}

export interface RunCliOptions {
  serviceFactory?: () => BacklogService;
  githubFactory?: () => GitHubPort;
  onAfterWrite?: () => void;
}

export async function runCli(
  argv: string[] = process.argv,
  serviceFactoryOrOptions?: (() => BacklogService) | RunCliOptions,
): Promise<void> {
  const callerCwd = process.env.INIT_CWD ?? process.cwd();
  const options: RunCliOptions =
    typeof serviceFactoryOrOptions === 'function'
      ? { serviceFactory: serviceFactoryOrOptions }
      : (serviceFactoryOrOptions ?? {});
  const program = new Command();

  program
    .name('backlog')
    .description('CLI y único escritor del backlog de tickets de Fivold')
    .showHelpAfterError('(usa --help para ver las opciones disponibles)');

  addJsonOption(program);

  const getService =
    options.serviceFactory ?? (() => new BacklogService({ cwd: callerCwd, env: process.env }));
  const getGitHub = options.githubFactory ?? (() => new FetchGitHubAdapter());

  registerCommands(program, getService, callerCwd, getGitHub, {
    onAfterWrite: options.onAfterWrite,
  });

  try {
    await program.parseAsync(argv);
  } catch (error) {
    const formatted = formatErrorMessage(error);
    if (wantsJsonFromArgv(argv)) {
      printJson({ ok: false, error: formatted });
    } else {
      writeStderr(`✖ [${formatted.code}] ${formatted.message}`);
    }
    process.exitCode = 1;
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith('main.ts') || process.argv[1].endsWith('main.js'));

if (isDirectExecution) {
  await runCli();
}
