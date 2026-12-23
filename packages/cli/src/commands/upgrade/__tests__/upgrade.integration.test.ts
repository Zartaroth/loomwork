import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, symlinkSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

const execFileAsync = promisify(execFile);
const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const BIN_PATH = path.join(CLI_ROOT, 'dist/loomwork.mjs');
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

/** A PATH with only `node` and `git`: no test may reach the Owner's Orca CLI. */
function minimalPath(): string {
  const bin = path.join(os.tmpdir(), `lw-upgrade-bin-${process.pid}`);
  mkdirSync(bin, { recursive: true });
  for (const name of ['git', 'node']) {
    const found = (process.env.PATH ?? '')
      .split(path.delimiter)
      .map((dir) => path.join(dir, name))
      .find((candidate) => existsSync(candidate));
    if (found !== undefined && !existsSync(path.join(bin, name))) {
      symlinkSync(found, path.join(bin, name));
    }
  }
  return bin;
}

function cleanEnv(cwd: string): NodeJS.ProcessEnv {
  // An empty home hides the Orca CLI shim: no test may reach the Owner's Orca.
  const home = path.join(cwd, '..', 'home');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    INIT_CWD: cwd,
    LOOMWORK_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_PUSH: '1',
    // Never reach a real Orca from a test.
    ORCA_CLI_COMMAND: '',
    PATH: minimalPath(),
    HOME: home,
    USERPROFILE: home,
  };
  for (const key of ['ORCA_AGENT_SESSION_ID', 'ORCA_TERMINAL_HANDLE', 'VITEST']) {
    delete env[key];
  }
  for (const key of ['LOOMWORK_ROLE', 'LOOMWORK_TIER']) {
    delete env[key];
  }
  return env;
}

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd, env: { ...process.env } });
}

async function run(args: string[], cwd: string): Promise<{ code: number; out: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [BIN_PATH, ...args], {
      cwd,
      env: cleanEnv(cwd),
      encoding: 'utf8',
    });
    return { code: 0, out: `${stdout}${stderr}` };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    return { code: failed.code ?? 1, out: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

/** A repo with the pre-0005 Spanish `fieldIds` and a hand-edited generated CLAUDE.md. */
async function makeOutdatedRepo(): Promise<{ repo: string; configPath: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-upgrade-'));
  tempDirs.push(root);
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo);
  await git(repo, ['init', '-b', 'develop']);
  await git(repo, ['config', 'user.name', 'Test User']);
  await git(repo, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Repo\n');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'chore: init']);
  const initRun = await run(['init', '--backlog-only', '--prefix', 'LW', '--language', 'en'], repo);
  if (initRun.code !== 0) {
    throw new Error(initRun.out);
  }
  const configPath = path.join(repo, '.loomwork', 'loomwork.yaml');
  const config = parseYaml(await fs.readFile(configPath, 'utf8')) as Record<string, unknown>;
  config.github = {
    owner: 'acme',
    repo: 'demo',
    projectNumber: 2,
    projectId: 'PVT_x',
    fieldIds: { estado: 'F_estado', fase: 'F_fase', tamano: 'F_tamano' },
  };
  config.agents = { tools: ['claude'] };
  await fs.writeFile(configPath, stringifyYaml(config, { lineWidth: 0 }));
  await git(path.join(repo, '.loomwork'), ['add', 'loomwork.yaml']);
  await git(path.join(repo, '.loomwork'), ['commit', '-m', 'chore(backlog): seed old schema']);
  await run(['agents', 'sync'], repo);
  await fs.appendFile(path.join(repo, 'CLAUDE.md'), '\nhand edit\n');
  return { repo, configPath };
}

describe('AC4: loomwork upgrade', () => {
  it('AC4: plans the migration and a diff, --dry-run writes nothing, --yes applies, a second run does nothing', async () => {
    const { repo, configPath } = await makeOutdatedRepo();
    const before = await fs.readFile(configPath, 'utf8');
    const claude = path.join(repo, 'CLAUDE.md');
    const edited = await fs.readFile(claude, 'utf8');

    const dry = await run(['upgrade', '--dry-run'], repo);
    expect(dry.code).toBe(0);
    expect(dry.out).toContain('0005');
    expect(dry.out).toContain('CLAUDE.md');
    expect(dry.out).toMatch(/^--- .*CLAUDE\.md/m);
    expect(dry.out).toMatch(/^\+\+\+ .*CLAUDE\.md/m);
    expect(dry.out).toMatch(/^-hand edit$/m);
    expect(await fs.readFile(configPath, 'utf8')).toBe(before);
    expect(await fs.readFile(claude, 'utf8')).toBe(edited);

    const applied = await run(['upgrade', '--yes'], repo);
    expect(applied.code).toBe(0);
    const config = await fs.readFile(configPath, 'utf8');
    expect(config).not.toContain('estado:');
    expect(config).toContain('F_estado');
    expect(await fs.readFile(claude, 'utf8')).not.toContain('hand edit');

    const again = await run(['upgrade', '--yes'], repo);
    expect(again.code).toBe(0);
    expect(again.out).toMatch(/nothing to do/i);
    const json = JSON.parse((await run(['upgrade', '--json'], repo)).out) as {
      ok: boolean;
      upToDate: boolean;
    };
    expect(json).toMatchObject({ ok: true, upToDate: true });
  });
});
