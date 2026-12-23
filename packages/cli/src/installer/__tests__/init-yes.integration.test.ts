import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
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
  const base = mkdtempSync(path.join(os.tmpdir(), 'lw-init-yes-'));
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

describe('AC1: init --yes', () => {
  it('AC1: installs backlog, docs, agent files and .gitignore, and a second run changes nothing', async () => {
    const repo = makeRepo();
    const first = await runLw(
      ['init', '--yes', '--name', 'demo', '--tools', 'claude,cursor'],
      repo,
    );
    expect(existsSync(path.join(repo, '.loomwork/loomwork.yaml'))).toBe(true);
    expect(existsSync(path.join(repo, 'docs/constitution.md'))).toBe(true);
    expect(existsSync(path.join(repo, 'CLAUDE.md'))).toBe(true);
    expect(existsSync(path.join(repo, '.cursor'))).toBe(true);
    expect(readFileSync(path.join(repo, '.gitignore'), 'utf8')).toContain('.loomwork/');
    for (const name of ['docs/constitution.md', 'CLAUDE.md', '.cursor/', 'claude', 'cursor']) {
      expect(first.stdout).toContain(name);
    }
    const before = readFileSync(path.join(repo, 'docs/constitution.md'), 'utf8');
    const second = await runLw(
      ['init', '--yes', '--name', 'demo', '--tools', 'claude,cursor'],
      repo,
    );
    expect(readFileSync(path.join(repo, 'docs/constitution.md'), 'utf8')).toBe(before);
    expect(second.stdout).toMatch(/skipped|unchanged/i);
    expect(second.stdout).not.toMatch(/created: docs/i);
  });
});

describe('AC2: init keeps its old behaviour without --yes', () => {
  it('AC2: without a TTY it initializes only the backlog and explains --yes in one line', async () => {
    const repo = makeRepo();
    const res = await runLw(['init', '--name', 'demo'], repo);
    expect(existsSync(path.join(repo, '.loomwork/loomwork.yaml'))).toBe(true);
    expect(existsSync(path.join(repo, 'docs/constitution.md'))).toBe(false);
    expect(existsSync(path.join(repo, 'AGENTS.md'))).toBe(false);
    const note = `${res.stdout}\n${res.stderr}`
      .split('\n')
      .filter((line) => line.includes('--yes'));
    expect(note).toHaveLength(1);
  });

  it('AC2: --backlog-only does exactly the same without the note', async () => {
    const repo = makeRepo();
    const res = await runLw(['init', '--backlog-only', '--name', 'demo'], repo);
    expect(existsSync(path.join(repo, '.loomwork/loomwork.yaml'))).toBe(true);
    expect(existsSync(path.join(repo, 'docs/constitution.md'))).toBe(false);
    expect(`${res.stdout}${res.stderr}`).not.toContain('--yes');
  });
});
