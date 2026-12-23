import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { isolatedCliEnv } from '../../../__tests__/support/isolated-env.ts';

const execFileAsync = promisify(execFile);
const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const BIN_PATH = path.join(CLI_ROOT, 'dist/loomwork.mjs');
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, env: isolatedCliEnv() });
  return stdout;
}

async function run(
  args: string[],
  cwd: string,
  extra: Record<string, string> = {},
): Promise<{ code: number; out: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [BIN_PATH, ...args], {
      cwd,
      env: isolatedCliEnv({ extra: { INIT_CWD: cwd, ...extra } }),
      encoding: 'utf8',
    });
    return { code: 0, out: `${stdout}${stderr}` };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    return { code: failed.code ?? 1, out: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

/** A repo whose `loomwork.yaml` still has the pre-0005 Spanish `fieldIds`. */
async function makeOutdatedRepo(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-upgrade-role-'));
  tempDirs.push(root);
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo);
  await git(repo, ['init', '-b', 'develop']);
  await git(repo, ['config', 'user.name', 'Test User']);
  await git(repo, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Repo\n');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'chore: init']);
  const init = await run(['init', '--backlog-only', '--prefix', 'LW', '--language', 'en'], repo);
  if (init.code !== 0) throw new Error(init.out);
  const configPath = path.join(repo, '.loomwork', 'loomwork.yaml');
  const config = parseYaml(await fs.readFile(configPath, 'utf8')) as Record<string, unknown>;
  config.github = {
    owner: 'acme',
    repo: 'demo',
    projectNumber: 2,
    projectId: 'PVT_x',
    fieldIds: { estado: 'F_estado', fase: 'F_fase', tamano: 'F_tamano' },
  };
  await fs.writeFile(configPath, stringifyYaml(config, { lineWidth: 0 }));
  await git(path.join(repo, '.loomwork'), ['add', 'loomwork.yaml']);
  await git(path.join(repo, '.loomwork'), ['commit', '-m', 'chore(backlog): seed old schema']);
  return repo;
}

/** Hash of every file outside git internals, plus every ref: any change shows up. */
async function snapshot(repo: string): Promise<string> {
  const hash = createHash('sha256');
  async function walk(dir: string): Promise<void> {
    const entries = (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else {
        hash.update(`${path.relative(repo, full)}\0`);
        hash.update(await fs.readFile(full));
      }
    }
  }
  await walk(repo);
  hash.update(await git(repo, ['for-each-ref']));
  hash.update(await git(path.join(repo, '.loomwork'), ['status', '--porcelain']));
  return hash.digest('hex');
}

const WORKER = { LOOMWORK_ROLE: 'worker', LOOMWORK_TIER: 'solver' };

describe('AC1: upgrade is Owner/Orchestrator only', () => {
  it('AC1: a worker running `upgrade --yes` gets PERMISSION_DENIED and nothing changes', async () => {
    const repo = await makeOutdatedRepo();
    const before = await snapshot(repo);

    const denied = await run(['upgrade', '--yes'], repo, WORKER);

    expect(denied.code).not.toBe(0);
    expect(denied.out).toContain('PERMISSION_DENIED');
    expect(await snapshot(repo)).toBe(before);
  });

  it('AC1: a worker is denied with --json too, and without --yes', async () => {
    const repo = await makeOutdatedRepo();
    const before = await snapshot(repo);

    const json = await run(['upgrade', '--yes', '--json'], repo, WORKER);
    const plain = await run(['upgrade'], repo, WORKER);

    expect(json.code).not.toBe(0);
    expect(json.out).toContain('PERMISSION_DENIED');
    expect(plain.code).not.toBe(0);
    expect(plain.out).toContain('PERMISSION_DENIED');
    expect(await snapshot(repo)).toBe(before);
  });

  it('AC1: `upgrade --dry-run` works for a worker and writes nothing', async () => {
    const repo = await makeOutdatedRepo();
    const before = await snapshot(repo);

    const dry = await run(['upgrade', '--dry-run'], repo, WORKER);

    expect(dry.code).toBe(0);
    expect(dry.out).toContain('0005');
    expect(await snapshot(repo)).toBe(before);
  });

  it('AC1: the Owner and the Orchestrator can still apply', async () => {
    for (const role of ['owner', 'orchestrator']) {
      const repo = await makeOutdatedRepo();
      const applied = await run(['upgrade', '--yes'], repo, { LOOMWORK_ROLE: role });
      expect(applied.code, applied.out).toBe(0);
      const config = await fs.readFile(path.join(repo, '.loomwork', 'loomwork.yaml'), 'utf8');
      expect(config).not.toContain('estado:');
    }
  });

  it('AC1: `migrate` (without --dry-run) is denied to a worker as well', async () => {
    const repo = await makeOutdatedRepo();
    const before = await snapshot(repo);

    const denied = await run(['migrate'], repo, WORKER);

    expect(denied.code).not.toBe(0);
    expect(denied.out).toContain('PERMISSION_DENIED');
    expect(await snapshot(repo)).toBe(before);
  });
});
