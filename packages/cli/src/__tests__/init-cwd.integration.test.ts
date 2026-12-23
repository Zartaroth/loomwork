import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { isolatedCliEnv } from './support/isolated-env.ts';

const execFileAsync = promisify(execFile);
const LW_SCRIPT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../scripts/lw.mjs',
);
const tempDirs: string[] = [];

async function makeRepo(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-cwd-'));
  tempDirs.push(root);
  const dir = path.join(root, 'loomwork');
  await fs.mkdir(dir);
  const git = (args: string[]) => execFileAsync('git', args, { cwd: dir });
  await git(['init', '-b', 'develop']);
  await git(['config', 'user.name', 'T']);
  await git(['config', 'user.email', 't@t.local']);
  await fs.writeFile(path.join(dir, 'README.md'), '# r\n');
  await git(['add', '.']);
  await git(['commit', '-m', 'chore: init']);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

function lw(args: string[], extra: Record<string, string>, cwd: string) {
  return execFileAsync(process.execPath, [LW_SCRIPT, ...args], {
    cwd,
    env: isolatedCliEnv({ extra }),
  });
}

describe('`pnpm lw` acts on the repository it is called from', () => {
  it('with INIT_CWD pointing to a temporary repo, init and create act there and not in the process cwd', async () => {
    const repo = await makeRepo();
    const elsewhere = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-elsewhere-'));
    tempDirs.push(elsewhere);
    const env = { INIT_CWD: repo };

    await lw(['init', '--prefix', 'LW', '--areas', 'core,github'], env, elsewhere);
    expect(existsSync(path.join(repo, '.loomwork', 'loomwork.yaml'))).toBe(true);
    expect(existsSync(path.join(elsewhere, '.loomwork'))).toBe(false);

    const { stdout } = await lw(
      ['create', '--title', 'Primero', '--type', 'feature', '--area', 'github', '--json'],
      env,
      elsewhere,
    );
    expect(JSON.parse(stdout).ticket.frontmatter.id).toBe('LW-0001');
    expect(existsSync(path.join(repo, '.loomwork', 'tickets', 'LW-0001.md'))).toBe(true);
  });

  it('without INIT_CWD uses process.cwd()', async () => {
    const repo = await makeRepo();
    await lw(['init'], {}, repo);
    expect(existsSync(path.join(repo, '.loomwork', 'loomwork.yaml'))).toBe(true);
  });
});
