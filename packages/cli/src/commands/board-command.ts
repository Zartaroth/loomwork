import type { Command } from 'commander';
import { BacklogError, type BacklogService } from '@loomwork/core';
import { startWebBoardServer } from '@loomwork/web';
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
        'Show the column summary in the terminal, or start the local web board (`board --web`)',
      )
      .option('--phase <N>', 'Filter by phase (phase id or null)')
      .option('--web', 'Start the local web board server instead of the terminal summary')
      .option('--port <n>', 'Port for --web (default: free port on 127.0.0.1)')
      .option('--no-open', 'Do not open a browser automatically with --web'),
  ).action(
    async (
      opts: { phase?: string; web?: boolean; port?: string; open?: boolean },
      cmd: Command,
    ) => {
      const jsonMode = isJsonMode(cmd);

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
    },
  );
}
