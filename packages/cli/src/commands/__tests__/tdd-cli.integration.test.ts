import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const BIN_PATH = path.join(CLI_ROOT, 'dist/loomwork.mjs');

const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function makeTempRepo(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-tdd-cli-'));
  tempRoots.push(root);
  const dir = path.join(root, 'repo');
  await fs.mkdir(dir);
  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.name', 'Test User'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: dir });
  await fs.writeFile(path.join(dir, 'README.md'), '# TDD CLI Repo\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: dir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: dir });
  return dir;
}

function cleanEnv(cwd?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    LOOMWORK_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_PUSH: '1',
  };
  if (cwd) {
    env.INIT_CWD = cwd;
  } else {
    delete env.INIT_CWD;
  }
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

function runBin(args: string[], cwd: string, includeInitCwd = true) {
  return execFileAsync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env: cleanEnv(includeInitCwd ? cwd : undefined),
    encoding: 'utf8',
  });
}

describe('loomwork test <id> CLI output and exit code', () => {
  it('failing related test exits with code 1, prints FAIL line and prints .loomwork/runs/<id>/1.log', async () => {
    const repoDir = await makeTempRepo();
    await runBin(['init', '--prefix', 'LW', '--areas', 'core,cli'], repoDir);

    const scriptPath = path.join(repoDir, 'scripts/fake-runner.mjs');
    await fs.mkdir(path.dirname(scriptPath), { recursive: true });
    await fs.writeFile(
      scriptPath,
      [
        'const mode = process.argv[2];',
        "if (mode === 'fail-related') {",
        "  console.log(' RUN  v5.1.2 /tmp/repo');",
        "  console.log(' ❯ src/broken.test.ts (1 test | 1 failed) 12ms');",
        "  console.log('   × broken test > fails AC1');",
        "  console.log(' FAIL  src/broken.test.ts > broken test > fails AC1');",
        "  console.log('AssertionError: expected 1 to be 2');",
        "  console.log(' Test Files  1 failed (1)');",
        "  console.log('      Tests  1 failed (1)');",
        '  process.exit(1);',
        '}',
        'process.exit(0);',
        '',
      ].join('\n'),
      'utf8',
    );
    await execFileAsync('git', ['add', 'scripts/fake-runner.mjs'], { cwd: repoDir });
    await execFileAsync('git', ['commit', '-m', 'chore: add fake runner'], { cwd: repoDir });

    await runBin(
      [
        'config',
        'set',
        'tdd.relatedCommand',
        JSON.stringify(`node ${scriptPath} fail-related {files}`),
      ],
      repoDir,
    );
    await runBin(
      ['config', 'set', 'tdd.testCommand', JSON.stringify(`node ${scriptPath} pass-all {base}`)],
      repoDir,
    );

    const specPath = path.join(repoDir, 'spec.md');
    await fs.writeFile(
      specPath,
      '### Objective\n\nTest runner CLI.\n\n### Context\n\nTDD.\n\n### Scope\n\nCLI test.\n\n### Done when\n\n- [ ] AC1 — Exits 1 on fail.\n',
      'utf8',
    );
    await runBin(
      [
        'create',
        '--title',
        'Test CLI runner',
        '--type',
        'feature',
        '--size',
        'M',
        '--phase',
        '0',
        '--area',
        'core',
        '--spec-file',
        specPath,
      ],
      repoDir,
    );
    await runBin(['move', 'LW-0001', 'ready'], repoDir);
    await runBin(['start', 'LW-0001', '--branch', 'feature/cli-test'], repoDir);

    const planPath = path.join(repoDir, 'plan.md');
    await fs.writeFile(planPath, '- [ ] T1 implement\n', 'utf8');
    await runBin(['plan', 'LW-0001', '--file', planPath], repoDir);
    await runBin(['plan-submit', 'LW-0001'], repoDir);

    await execFileAsync('git', ['checkout', '-b', 'feature/cli-test'], { cwd: repoDir });
    await fs.writeFile(path.join(repoDir, 'changed.ts'), 'export const x = 1;\n', 'utf8');
    await execFileAsync('git', ['add', 'changed.ts'], { cwd: repoDir });
    await execFileAsync('git', ['commit', '-m', 'feat: change'], { cwd: repoDir });

    let exitCode = 0;
    let stdout: string;
    try {
      const res = await runBin(['test', 'LW-0001'], repoDir, false);
      stdout = res.stdout;
    } catch (error) {
      const err = error as { code?: number | string; stdout?: string };
      exitCode = typeof err.code === 'number' ? err.code : 1;
      stdout = err.stdout ?? '';
    }

    expect(exitCode).toBe(1);
    expect(stdout).toContain('FAIL  src/broken.test.ts');
    expect(stdout).toContain('.loomwork/runs/LW-0001/1.log');
    expect(existsSync(path.join(repoDir, '.loomwork/runs/LW-0001/1.log'))).toBe(true);
  });
});
