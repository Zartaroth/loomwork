import { readFile } from 'node:fs/promises';
import { BacklogError } from '@loomwork/core';
import { startServeBoardServer } from '@loomwork/web';
import { writeStdout } from '../format/index.ts';

export interface BoardServeOptions {
  serve?: boolean;
  web?: boolean;
  source?: string;
  host?: string;
  port?: string;
  cacheDir?: string;
  refresh?: string;
  viewersFile?: string;
  sessionHours?: string;
  trustProxy?: boolean;
  open?: boolean;
  phase?: string;
}

export const SERVE_ONLY_FLAGS = [
  ['source', '--source'],
  ['host', '--host'],
  ['cacheDir', '--cache-dir'],
  ['refresh', '--refresh'],
  ['viewersFile', '--viewers-file'],
  ['sessionHours', '--session-hours'],
  ['trustProxy', '--trust-proxy'],
] as const;

function parsePositiveNumber(raw: string, flag: string, allowZero: boolean): number {
  const num = Number(raw);
  if (raw.trim() === '' || !Number.isFinite(num) || num < 0 || (!allowZero && num === 0)) {
    throw new BacklogError('VALIDATION_ERROR', `Invalid ${flag} "${raw}".`);
  }
  return num;
}

function parsePort(raw: string): number {
  const num = Number(raw);
  if (raw.trim() === '' || !Number.isInteger(num) || num < 0 || num > 65535) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Invalid port "${raw}". Expected an integer between 0 and 65535.`,
    );
  }
  return num;
}

/** Rejects flags that make no sense with `--serve`, or that belong to it without `--serve`. */
export function assertServeFlags(opts: BoardServeOptions, jsonMode: boolean): void {
  if (!opts.serve) {
    const stray = SERVE_ONLY_FLAGS.find(([key]) => opts[key] !== undefined);
    if (stray) {
      throw new BacklogError('VALIDATION_ERROR', `${stray[1]} requires --serve.`);
    }
    return;
  }
  if (opts.web) {
    throw new BacklogError('VALIDATION_ERROR', '--serve cannot be combined with --web.');
  }
  if (jsonMode) {
    throw new BacklogError('VALIDATION_ERROR', '--serve cannot be combined with --json.');
  }
  if (opts.phase !== undefined) {
    throw new BacklogError('VALIDATION_ERROR', '--phase does not apply to --serve.');
  }
}

async function readViewers(opts: BoardServeOptions): Promise<string> {
  if (opts.viewersFile) {
    try {
      return await readFile(opts.viewersFile, 'utf8');
    } catch {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Cannot read --viewers-file "${opts.viewersFile}".`,
      );
    }
  }
  const fromEnv = process.env.LOOMWORK_BOARD_VIEWERS;
  if (!fromEnv || fromEnv.trim() === '') {
    throw new BacklogError(
      'VALIDATION_ERROR',
      'No viewers: set LOOMWORK_BOARD_VIEWERS (lines "name:sha256hex[:filter]") or pass --viewers-file.',
    );
  }
  return fromEnv;
}

/** Runs `loomwork board --serve` until SIGINT or SIGTERM. */
export async function runBoardServe(
  opts: BoardServeOptions,
  waitForShutdown: () => Promise<void>,
): Promise<void> {
  if (!opts.source) {
    throw new BacklogError('VALIDATION_ERROR', '--serve requires --source <git-url|path>.');
  }
  const secret = process.env.LOOMWORK_BOARD_SECRET;
  if (!secret) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      'LOOMWORK_BOARD_SECRET is required (at least 32 bytes) to sign session cookies.',
    );
  }
  const viewersText = await readViewers(opts);

  let server;
  try {
    server = await startServeBoardServer({
      source: opts.source,
      cacheDir: opts.cacheDir,
      host: opts.host,
      port: opts.port !== undefined ? parsePort(opts.port) : undefined,
      refreshSeconds:
        opts.refresh !== undefined
          ? parsePositiveNumber(opts.refresh, '--refresh', true)
          : undefined,
      sessionHours:
        opts.sessionHours !== undefined
          ? parsePositiveNumber(opts.sessionHours, '--session-hours', false)
          : undefined,
      trustProxy: opts.trustProxy === true,
      viewersText,
      secret,
      hookSecret: process.env.LOOMWORK_BOARD_HOOK_SECRET || undefined,
      onError: (error) =>
        process.stderr.write(
          `board refresh failed: ${error instanceof Error ? error.message : String(error)}\n`,
        ),
    });
  } catch (error) {
    if (error instanceof BacklogError) {
      throw error;
    }
    throw new BacklogError(
      'VALIDATION_ERROR',
      error instanceof Error ? error.message : String(error),
    );
  }
  writeStdout(
    `Loomwork board listening on ${server.host}:${server.port} (read-only). Put a TLS proxy in front.`,
  );
  await waitForShutdown();
  await server.close();
}
