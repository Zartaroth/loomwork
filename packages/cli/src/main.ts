import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { ZodError } from 'zod';
import { BacklogError, BacklogService } from '@loomwork/core';
import { FetchGitHubAdapter, type GitHubPort } from '@loomwork/github';
import { addJsonOption, registerCommands } from './commands/index.ts';
import { printJson, writeStderr } from './format/index.ts';
import { configureGroupedHelp } from './help.ts';

declare const __LOOMWORK_VERSION__: string | undefined;

function resolvePackageVersion(): string {
  if (typeof __LOOMWORK_VERSION__ === 'string' && __LOOMWORK_VERSION__.length > 0) {
    return __LOOMWORK_VERSION__;
  }
  try {
    const pkgUrl = new URL('../package.json', import.meta.url);
    const pkg = JSON.parse(readFileSync(pkgUrl, 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function wantsJsonFromArgv(argv: readonly string[]): boolean {
  return argv.includes('--json');
}

function formatErrorMessage(error: unknown): { code: string; message: string } {
  if (error instanceof BacklogError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof ZodError) {
    const detail = error.issues
      .map((issue) => `${issue.path.join('.') || 'value'}: ${issue.message}`)
      .join('; ');
    return { code: 'VALIDATION_ERROR', message: `Invalid value: ${detail}` };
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
  env?: NodeJS.ProcessEnv;
}

export async function runCli(
  argv: string[] = process.argv,
  serviceFactoryOrOptions?: (() => BacklogService) | RunCliOptions,
): Promise<void> {
  const options: RunCliOptions =
    typeof serviceFactoryOrOptions === 'function'
      ? { serviceFactory: serviceFactoryOrOptions }
      : (serviceFactoryOrOptions ?? {});
  const env = options.env ?? process.env;
  const callerCwd = env.INIT_CWD ?? process.cwd();
  const program = new Command();

  program
    .name('loomwork')
    .version(resolvePackageVersion())
    .description('Loomwork CLI and single writer for project backlogs')
    .enablePositionalOptions()
    .showHelpAfterError('(use --help to see available options)');

  configureGroupedHelp(program);
  addJsonOption(program);

  const getService = options.serviceFactory ?? (() => new BacklogService({ cwd: callerCwd, env }));
  const getGitHub = options.githubFactory ?? (() => new FetchGitHubAdapter());

  registerCommands(program, getService, callerCwd, getGitHub, {
    onAfterWrite: options.onAfterWrite,
    env,
    runAsInner: (innerArgv, innerEnv) => runCli(innerArgv, { ...options, env: innerEnv }),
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

function isDirectCliRun(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectCliRun()) {
  await runCli();
}
