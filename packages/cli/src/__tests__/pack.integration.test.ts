import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('AC5: pnpm pack produces self-contained tarball runnable offline via npx loomwork', () => {
  it('AC5: pnpm pack tarball installed in an empty temp folder runs npx loomwork --help', async () => {
    const packDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-pack-'));
    const installDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-consumer-'));
    tempDirs.push(packDir, installDir);

    await execFileAsync('pnpm', ['pack', '--pack-destination', packDir], {
      cwd: CLI_ROOT,
      encoding: 'utf8',
    });

    const files = await fs.readdir(packDir);
    const tarballName = files.find((name) => name.endsWith('.tgz'));
    expect(tarballName).toBeDefined();
    const tarballPath = path.join(packDir, tarballName ?? '');

    await fs.writeFile(
      path.join(installDir, 'package.json'),
      JSON.stringify({ name: 'consumer-test', version: '1.0.0', private: true }, null, 2),
      'utf8',
    );

    await execFileAsync('npm', ['install', '--offline', '--no-audit', '--no-fund', tarballPath], {
      cwd: installDir,
      encoding: 'utf8',
    });

    const helpRes = await execFileAsync(
      'npx',
      ['--offline', '--no-install', 'loomwork', '--help'],
      {
        cwd: installDir,
        encoding: 'utf8',
      },
    );
    expect(helpRes.stdout).toContain('loomwork');
    expect(helpRes.stdout).toContain('Backlog');
    expect(helpRes.stdout).toContain('Ticket workflow');
  }, 30_000);
});
