import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const LW_SCRIPT = path.join(ROOT_DIR, 'scripts/lw.mjs');
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeRepo(): string {
  const base = mkdtempSync(path.join(os.tmpdir(), 'lw-agents-tools-'));
  temps.push(base);
  const repo = path.join(base, 'demo-app');
  mkdirSync(repo);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
  git('init', '-b', 'develop');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@loomwork.local');
  writeFileSync(path.join(repo, 'README.md'), '# Demo\n');
  git('add', 'README.md');
  git('commit', '-m', 'chore: init');
  return repo;
}

function runLw(args: string[], cwd: string) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'lw-home-'));
  temps.push(home);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    INIT_CWD: cwd,
    LOOMWORK_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_PUSH: '1',
  };
  for (const key of [
    'ORCA_CLI_COMMAND',
    'ORCA_AGENT_SESSION_ID',
    'ORCA_TERMINAL_HANDLE',
    'VITEST',
  ]) {
    delete env[key];
  }
  return execFileAsync(process.execPath, [LW_SCRIPT, ...args], { cwd, env, encoding: 'utf8' });
}

describe('LW-0040: init persists agents.tools', () => {
  it('AC2: agents check exits 0 and upgrade --dry-run plans no removal after init --tools claude,cursor', async () => {
    const repo = makeRepo();
    await runLw(['init', '--yes', '--name', 'demo', '--tools', 'claude,cursor'], repo);
    const config = await runLw(['config', 'get', 'agents.tools'], repo);
    expect(config.stdout).toMatch(/claude[\s\S]*cursor/);
    expect(config.stdout).not.toMatch(/cursor[\s\S]*claude/);
    const yaml = readFileSync(path.join(repo, '.loomwork/loomwork.yaml'), 'utf8');
    expect(yaml).toMatch(/agents:\s*\n\s+tools:/);
    await expect(runLw(['agents', 'check'], repo)).resolves.toBeDefined();
    const upgrade = await runLw(['upgrade', '--dry-run'], repo);
    expect(upgrade.stdout).toMatch(/nothing to do/i);
    expect(upgrade.stdout).not.toMatch(/remove/i);
  });
});
