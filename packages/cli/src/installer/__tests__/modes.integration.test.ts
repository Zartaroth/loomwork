import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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

function makeRepo(files: Record<string, string>): string {
  const base = mkdtempSync(path.join(os.tmpdir(), 'lw-modes-'));
  temps.push(base);
  const repo = path.join(base, 'demo-app');
  mkdirSync(repo);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
  git('init', '-b', 'develop');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@loomwork.local');
  writeFileSync(path.join(repo, '.gitignore'), 'node_modules\n');
  for (const [file, content] of Object.entries(files)) {
    writeFileSync(path.join(repo, file), content);
  }
  git('add', '.');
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

function ticketFiles(repo: string): string[] {
  return readdirSync(path.join(repo, '.loomwork/tickets'));
}

describe('AC1/AC3/AC5: init modes against the real backlog', () => {
  it('AC1: --mode new creates the phases and the first ticket', async () => {
    const repo = makeRepo({});
    await runLw(
      [
        'init',
        '--yes',
        '--mode',
        'new',
        '--name',
        'demo',
        '--prefix',
        'DM',
        '--goal',
        'Ship it',
        '--phases',
        'Build,Ship',
        '--tools',
        'claude',
      ],
      repo,
    );
    const config = readFileSync(path.join(repo, '.loomwork/loomwork.yaml'), 'utf8');
    expect(config).toContain('Build');
    expect(config).toContain('Ship');
    expect(ticketFiles(repo)).toEqual(['DM-0001.md']);
    const ticket = readFileSync(path.join(repo, '.loomwork/tickets/DM-0001.md'), 'utf8');
    expect(ticket).toContain('role: orchestrator');
    expect(ticket).toContain('loomwork-init-docs');
    expect(readFileSync(path.join(repo, 'docs/sdd/01-vision-and-scope.md'), 'utf8')).toContain(
      'Ship it',
    );
  });

  it('AC5: --yes on a repository with files adopts it and leaves its files alone', async () => {
    const repo = makeRepo({ 'README.md': '# Mine\n' });
    await runLw(['init', '--yes', '--name', 'demo', '--prefix', 'DM', '--tools', 'claude'], repo);
    expect(readFileSync(path.join(repo, 'README.md'), 'utf8')).toBe('# Mine\n');
    const ticket = readFileSync(path.join(repo, '.loomwork/tickets/DM-0001.md'), 'utf8');
    expect(ticket).toContain('loomwork-adopt');
    expect(ticket).toContain('size: L');
  });
});
