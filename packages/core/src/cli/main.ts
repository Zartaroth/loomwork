#!/usr/bin/env tsx
import { Command } from 'commander';
import { ZodError } from 'zod';
import { BacklogService } from '../core/service.ts';
import { BacklogError } from '../domain/errors.ts';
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

export async function runCli(
  argv: string[] = process.argv,
  serviceFactory?: () => BacklogService,
): Promise<void> {
  const callerCwd = process.env.INIT_CWD ?? process.cwd();
  const program = new Command();

  program
    .name('backlog')
    .description('CLI y único escritor del backlog de tickets de Fivold')
    .showHelpAfterError('(usa --help para ver las opciones disponibles)');

  addJsonOption(program);

  const getService =
    serviceFactory ?? (() => new BacklogService({ cwd: callerCwd, env: process.env }));

  registerCommands(program, getService, callerCwd);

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
