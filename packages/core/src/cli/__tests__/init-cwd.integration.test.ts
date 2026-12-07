import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const LW_SCRIPT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../scripts/lw.mjs',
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

function lw(args: string[], env: NodeJS.ProcessEnv, cwd: string) {
  const clean: NodeJS.ProcessEnv = { ...process.env, ...env };
  for (const key of ['ORCA_AGENT_SESSION_ID', 'ORCA_TERMINAL_HANDLE', 'VITEST']) delete clean[key];
  return execFileAsync(process.execPath, [LW_SCRIPT, ...args], { cwd, env: clean });
}

describe('`pnpm lw` actúa sobre el repositorio desde el que se llama', () => {
  it('con INIT_CWD apuntando a un repo temporal, init y create actúan allí y no en el cwd del proceso', async () => {
    const repo = await makeRepo();
    const elsewhere = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-elsewhere-'));
    tempDirs.push(elsewhere);
    const env = { INIT_CWD: repo, BACKLOG_DISABLE_SYNC: '1', BACKLOG_DISABLE_PUSH: '1' };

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

  it('sin INIT_CWD usa process.cwd()', async () => {
    const repo = await makeRepo();
    const env = { INIT_CWD: undefined, BACKLOG_DISABLE_SYNC: '1', BACKLOG_DISABLE_PUSH: '1' };
    const clean = { ...process.env, ...env } as NodeJS.ProcessEnv;
    delete clean.INIT_CWD;
    for (const key of ['ORCA_AGENT_SESSION_ID', 'ORCA_TERMINAL_HANDLE', 'VITEST'])
      delete clean[key];
    await execFileAsync(process.execPath, [LW_SCRIPT, 'init'], { cwd: repo, env: clean });
    expect(existsSync(path.join(repo, '.loomwork', 'loomwork.yaml'))).toBe(true);
  });
});
