import type { Command } from 'commander';
import { BacklogError, type BacklogService } from '@loomwork/core';
import { startWebBoardServer } from '@loomwork/web';
import { assertServeFlags, runBoardServe, type BoardServeOptions } from './board-serve.ts';
import { formatBoard, printJson, writeStdout } from '../format/index.ts';
import {
  addJsonOption,
  isJsonMode,
  openBrowserUrl,
  parsePhase,
  type ServiceGetter,
} from '../lib/index.ts';

function parseServerPort(raw: string): number {
  const num = Number(raw);
  if (raw.trim() === '' || !Number.isInteger(num) || num < 0 || num > 65535) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Invalid port "${raw}". Expected an integer between 0 and 65535.`,
    );
  }
  return num;
}

async function waitForShutdownSignal(): Promise<void> {
  await new Promise<void>((resolve) => {
    const onSignal = () => {
      process.off('SIGINT', onSignal);
      process.off('SIGTERM', onSignal);
      resolve();
    };
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
  });
}

export function registerBoardCommand(
  program: Command,
  getService: ServiceGetter,
  callerCwd: string,
): void {
  addJsonOption(
    program
      .command('board')
      .description(
        'Show the column summary in the terminal, start the local web board (`board --web`), or run the deployable read-only board (`board --serve`)',
      )
      .option('--phase <N>', 'Filter by phase (phase id or null)')
      .option('--web', 'Start the local web board server instead of the terminal summary')
      .option(
        '--port <n>',
        'Port for --web (default: free port on 127.0.0.1) or --serve (default: 8080)',
      )
      .option('--no-open', 'Do not open a browser automatically with --web')
      .option('--serve', 'Run the deployable read-only board with viewer sign-in (ADR-0009)')
      .option(
        '--source <git-url|path>',
        'With --serve: repository whose `loomwork` branch is shown',
      )
      .option('--host <host>', 'With --serve: address to bind (default: 0.0.0.0)')
      .option(
        '--cache-dir <dir>',
        'With --serve: folder for the clone (default: a temporary folder)',
      )
      .option(
        '--refresh <seconds>',
        'With --serve: seconds between refreshes, 0 for none (default: 60)',
      )
      .option(
        '--viewers-file <file>',
        'With --serve: viewer lines `name:sha256hex[:filter]` (else LOOMWORK_BOARD_VIEWERS)',
      )
      .option('--session-hours <n>', 'With --serve: hours a sign-in lasts (default: 12)')
      .option(
        '--trust-proxy',
        'With --serve: count logins by X-Forwarded-For (only behind a proxy that sets it)',
      )
      .addHelpText(
        'after',
        `
Serve mode (--serve) settings come from the environment:
  LOOMWORK_BOARD_SECRET       signs session cookies, at least 32 bytes (required)
  LOOMWORK_BOARD_VIEWERS      viewers, one "name:sha256hex[:epics=EPIC-01|areas=api,web]" per line
  LOOMWORK_BOARD_HOOK_SECRET  bearer token of POST /hooks/refresh (the hook is off without it)
--serve binds to --host (default 0.0.0.0) and --port (default 8080); run it behind a TLS proxy.`,
      ),
  ).action(async (opts: BoardServeOptions & { open?: boolean }, cmd: Command) => {
    const jsonMode = isJsonMode(cmd);
    assertServeFlags(opts, jsonMode);

    if (opts.serve) {
      await runBoardServe(opts, waitForShutdownSignal);
      return;
    }

    if (opts.web) {
      if (jsonMode) {
        throw new BacklogError('VALIDATION_ERROR', '--web cannot be combined with --json.');
      }
      const port = opts.port !== undefined ? parseServerPort(opts.port) : undefined;
      const initialPhase = opts.phase !== undefined ? parsePhase(opts.phase) : undefined;

      const server = await startWebBoardServer({
        cwd: callerCwd,
        port,
        initialPhase,
      });
      writeStdout(server.url);
      if (opts.open !== false) {
        openBrowserUrl(server.url);
      }
      await waitForShutdownSignal();
      await server.close();
      return;
    }

    if (opts.port !== undefined || opts.open === false) {
      throw new BacklogError('VALIDATION_ERROR', '--port and --no-open require --web.');
    }

    const service: BacklogService = getService();
    const summary = await service.board(
      opts.phase !== undefined ? parsePhase(opts.phase) : undefined,
    );
    if (jsonMode) {
      printJson({ ok: true, board: summary });
      return;
    }
    writeStdout(formatBoard(summary, (await service.getConfig()).project.language));
  });
}
