import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const BIN_PATH = path.join(CLI_ROOT, 'dist/loomwork.mjs');

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function makeTempRepo(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-config-cmd-'));
  tempDirs.push(root);
  const dir = path.join(root, 'repo');
  await fs.mkdir(dir);
  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.name', 'Test User'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: dir });
  await fs.writeFile(path.join(dir, 'README.md'), '# Repo\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: dir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: dir });
  return dir;
}

function cleanEnv(cwd: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    INIT_CWD: cwd,
    LOOMWORK_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_PUSH: '1',
  };
  for (const key of [
    'ORCA_AGENT_SESSION_ID',
    'ORCA_TERMINAL_HANDLE',
    'VITEST',
    'LOOMWORK_ROLE',
    'LOOMWORK_TIER',
  ]) {
    delete env[key];
  }
  return env;
}

function runBin(args: string[], cwd: string) {
  return execFileAsync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env: cleanEnv(cwd),
    encoding: 'utf8',
  });
}

describe('AC6: loomwork config get and config set CLI', () => {
  it('AC6: CLI config set and config get handle JSON values, schema errors, and worker permissions', async () => {
    const repoDir = await makeTempRepo();
    await runBin(['init', '--prefix', 'LW', '--areas', 'core,cli'], repoDir);
    const configPath = path.join(repoDir, '.loomwork/loomwork.yaml');

    const beforeCommits = Number(
      (
        await execFileAsync('git', ['rev-list', '--count', 'HEAD'], {
          cwd: path.join(repoDir, '.loomwork'),
        })
      ).stdout.trim(),
    );

    await runBin(['config', 'set', 'tdd.checks.core', '["pnpm lint","pnpm typecheck"]'], repoDir);
    const afterCommits = Number(
      (
        await execFileAsync('git', ['rev-list', '--count', 'HEAD'], {
          cwd: path.join(repoDir, '.loomwork'),
        })
      ).stdout.trim(),
    );
    expect(afterCommits).toBe(beforeCommits + 1);

    const getJsonRes = await runBin(['config', 'get', 'tdd.checks.core', '--json'], repoDir);
    const getJson = JSON.parse(getJsonRes.stdout) as { ok: boolean; value: string[] };
    expect(getJson.ok).toBe(true);
    expect(getJson.value).toEqual(['pnpm lint', 'pnpm typecheck']);

    const getTextRes = await runBin(['config', 'get', 'tdd.checks.core'], repoDir);
    expect(getTextRes.stdout).toContain('pnpm lint');

    const yamlSnapshot = await fs.readFile(configPath, 'utf8');

    let invalidSchemaExit = 0;
    try {
      await runBin(['config', 'set', 'wip.maxActive', '-5'], repoDir);
    } catch (error) {
      invalidSchemaExit = (error as { code?: number }).code ?? 1;
    }
    expect(invalidSchemaExit).toBe(1);
    expect(await fs.readFile(configPath, 'utf8')).toBe(yamlSnapshot);

    let invalidJsonExit = 0;
    try {
      await runBin(['config', 'set', 'tdd.checks.core', 'not-valid-json'], repoDir);
    } catch (error) {
      invalidJsonExit = (error as { code?: number }).code ?? 1;
    }
    expect(invalidJsonExit).toBe(1);
    expect(await fs.readFile(configPath, 'utf8')).toBe(yamlSnapshot);

    const wtDir = path.join(path.dirname(repoDir), 'wt-worker');
    await execFileAsync('git', ['worktree', 'add', '-b', 'feature/wt', wtDir, 'develop'], {
      cwd: repoDir,
    });

    let workerErrStdout = '';
    let workerExit = 0;
    try {
      await runBin(['config', 'set', 'wip.maxActive', '10', '--json'], wtDir);
    } catch (error) {
      const err = error as { code?: number; stdout?: string };
      workerExit = err.code ?? 1;
      workerErrStdout = err.stdout ?? '';
    }
    expect(workerExit).toBe(1);
    expect(workerErrStdout).toContain('PERMISSION_DENIED');
    expect(await fs.readFile(configPath, 'utf8')).toBe(yamlSnapshot);

    const workerGet = await runBin(['config', 'get', 'tdd.checks.core', '--json'], wtDir);
    expect(JSON.parse(workerGet.stdout).value).toEqual(['pnpm lint', 'pnpm typecheck']);
  });
});
