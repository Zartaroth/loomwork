import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { isolatedCliEnv } from './support/isolated-env.ts';

const execFileAsync = promisify(execFile);
const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BIN_PATH = path.join(CLI_ROOT, 'dist/loomwork.mjs');

function run(args: string[]) {
  return execFileAsync(process.execPath, [BIN_PATH, ...args], {
    cwd: CLI_ROOT,
    env: isolatedCliEnv({ orca: 'absent' }),
    encoding: 'utf8',
  });
}

describe('LW-0023 AC5: board --serve in the CLI', () => {
  it('lists the serve flags in `board --help`', async () => {
    const { stdout } = await run(['board', '--help']);
    for (const flag of [
      '--serve',
      '--source',
      '--host',
      '--port',
      '--cache-dir',
      '--refresh',
      '--viewers-file',
      '--session-hours',
    ]) {
      expect(stdout, flag).toContain(flag);
    }
    expect(stdout).toContain('LOOMWORK_BOARD_SECRET');
  });

  it('refuses --serve with --web or --json, and without the required settings', async () => {
    await expect(run(['board', '--serve', '--web'])).rejects.toMatchObject({
      stderr: expect.stringContaining('--serve cannot be combined with --web'),
    });
    const jsonError = await run(['board', '--serve', '--json']).then(
      () => null,
      (error: { stdout: string }) => JSON.parse(error.stdout) as unknown,
    );
    expect(jsonError).toMatchObject({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('--serve cannot be combined with --json'),
      },
    });
    await expect(run(['board', '--serve', '--source', '/nowhere'])).rejects.toMatchObject({
      stderr: expect.stringContaining('LOOMWORK_BOARD_SECRET'),
    });
  });
});
