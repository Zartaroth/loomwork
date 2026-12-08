import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MONOREPO_ROOT = path.resolve(CLI_ROOT, '../..');
const BIN_PATH = path.join(CLI_ROOT, 'dist/loomwork.mjs');
const LW_SCRIPT = path.join(MONOREPO_ROOT, 'scripts/lw.mjs');

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function makeTempRepo(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-cli-e2e-'));
  tempDirs.push(dir);
  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.name', 'Test User'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: dir });
  await fs.writeFile(path.join(dir, 'README.md'), '# E2E Repo\n', 'utf8');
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

describe('AC2: end-to-end workflow via bundled loomwork binary and lw.mjs', () => {
  it('AC2: end-to-end init -> create -> move ready -> start -> plan -> task -> log -> red -> report -> review -> check via built binary', async () => {
    const repoDir = await makeTempRepo();

    await runBin(['init', '--prefix', 'LW', '--areas', 'core,cli'], repoDir);
    expect(existsSync(path.join(repoDir, '.loomwork/loomwork.yaml'))).toBe(true);

    await runBin(
      ['config', 'set', 'tdd.relatedCommand', '"node -e \\"process.exit(0)\\""'],
      repoDir,
    );
    await runBin(['config', 'set', 'tdd.testCommand', '"node -e \\"process.exit(0)\\""'], repoDir);

    const specPath = path.join(repoDir, 'spec.md');
    await fs.writeFile(
      specPath,
      '### Objective\n\nShip feature.\n\n### Context\n\nCLI E2E.\n\n### Scope\n\nTemp repo.\n\n### Done when\n\n- [ ] AC1 — Works end to end.\n',
      'utf8',
    );
    const created = await runBin(
      [
        'create',
        '--title',
        'End to end CLI feature',
        '--type',
        'feature',
        '--size',
        'M',
        '--phase',
        '0',
        '--area',
        'cli',
        '--spec-file',
        specPath,
        '--json',
      ],
      repoDir,
    );
    const createdJson = JSON.parse(created.stdout) as { ticket: { frontmatter: { id: string } } };
    expect(createdJson.ticket.frontmatter.id).toBe('LW-0001');

    await runBin(['move', 'LW-0001', 'ready'], repoDir);
    await runBin(['start', 'LW-0001', '--branch', 'feature/e2e'], repoDir);

    const planPath = path.join(repoDir, 'plan.md');
    await fs.writeFile(planPath, '- [ ] T1 red: AC1\n- [ ] T2 green: impl\n', 'utf8');
    await runBin(['plan', 'LW-0001', '--file', planPath], repoDir);
    await runBin(['plan-submit', 'LW-0001'], repoDir);
    await runBin(['task', 'LW-0001', 'T1', '--done'], repoDir);
    await runBin(['log', 'LW-0001', '--text', 'Added contract test'], repoDir);

    await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(repoDir, 'src/sample.test.ts'),
      'export const ok = true;\n',
      'utf8',
    );
    await execFileAsync('git', ['add', 'src/sample.test.ts'], { cwd: repoDir });
    await execFileAsync('git', ['commit', '-m', 'test(cli): red — LW-0001'], { cwd: repoDir });

    await runBin(['red', 'LW-0001'], repoDir);
    await runBin(['verify', 'LW-0001'], repoDir);

    const reportPath = path.join(repoDir, 'report.md');
    await fs.writeFile(reportPath, 'All checks green.\n', 'utf8');
    await runBin(['report', 'LW-0001', '--file', reportPath], repoDir);
    await runBin(['review', 'LW-0001', '--pr', '1'], repoDir);

    const checkRes = await runBin(['check', '--json'], repoDir);
    const checkJson = JSON.parse(checkRes.stdout) as { ok: boolean; ticketCount: number };
    expect(checkJson.ok).toBe(true);
    expect(checkJson.ticketCount).toBe(1);
  });

  it('AC2b: scripts/lw.mjs runs bundled binary (building if missing) and respects INIT_CWD', async () => {
    const repoDir = await makeTempRepo();
    const elsewhere = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-elsewhere-'));
    tempDirs.push(elsewhere);

    await fs.rm(path.dirname(BIN_PATH), { recursive: true, force: true });
    expect(existsSync(BIN_PATH)).toBe(false);

    const versionRes = await execFileAsync(process.execPath, [LW_SCRIPT, '--version'], {
      cwd: elsewhere,
      env: cleanEnv(repoDir),
      encoding: 'utf8',
    });
    expect(existsSync(BIN_PATH)).toBe(true);
    expect(versionRes.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);

    await execFileAsync(
      process.execPath,
      [LW_SCRIPT, 'init', '--prefix', 'TW', '--areas', 'core'],
      {
        cwd: elsewhere,
        env: cleanEnv(repoDir),
        encoding: 'utf8',
      },
    );

    expect(existsSync(path.join(repoDir, '.loomwork/loomwork.yaml'))).toBe(true);
    expect(existsSync(path.join(elsewhere, '.loomwork'))).toBe(false);
  });
});
