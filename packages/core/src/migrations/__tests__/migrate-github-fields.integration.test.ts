import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const LW_SCRIPT = path.join(ROOT_DIR, 'scripts/lw.mjs');
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

function cleanCliEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    BACKLOG_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_PUSH: '1',
  };
  for (const key of [
    'ORCA_AGENT_SESSION_ID',
    'ORCA_TERMINAL_HANDLE',
    'ORCA_CLI_COMMAND',
    'LOOMWORK_ROLE',
    'LOOMWORK_TIER',
    'VITEST',
  ]) {
    delete env[key];
  }
  return env;
}

async function runLw(args: string[], cwd: string): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync(process.execPath, [LW_SCRIPT, ...args], {
    cwd,
    env: { ...cleanCliEnv(), INIT_CWD: cwd },
    encoding: 'utf8',
  });
}

async function createRepoWithSpanishFieldIds(): Promise<{ repoDir: string; loomworkDir: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-migrate-0005-'));
  tempRoots.push(root);
  const repoDir = path.join(root, 'repo');
  await fs.mkdir(repoDir);
  await git(repoDir, ['init', '-b', 'develop']);
  await git(repoDir, ['config', 'user.name', 'Test User']);
  await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Repo\n', 'utf8');
  await git(repoDir, ['add', 'README.md']);
  await git(repoDir, ['commit', '-m', 'chore: init']);

  await runLw(['init', '--prefix', 'LW', '--language', 'en'], repoDir);

  const loomworkDir = path.join(repoDir, '.loomwork');
  const configPath = path.join(loomworkDir, 'loomwork.yaml');
  const cfg = parseYaml(await fs.readFile(configPath, 'utf8')) as Record<string, unknown>;
  cfg.github = {
    owner: 'Zartaroth',
    repo: 'loomwork',
    projectNumber: 2,
    projectId: 'PVT_kwHOApFR_M4Bu4h9',
    fieldIds: {
      estado: 'PVTSSF_estado',
      fase: 'PVTSSF_fase',
      agente: 'PVTSSF_agente',
      tamano: 'PVTSSF_tamano',
      prioridad: 'PVTSSF_prioridad',
      areas: 'PVTF_areas',
    },
  };
  await fs.writeFile(configPath, stringifyYaml(cfg, { lineWidth: 0 }), 'utf8');
  await git(loomworkDir, ['add', 'loomwork.yaml']);
  await git(loomworkDir, ['commit', '-m', 'chore(backlog): seed Spanish fieldIds']);
  return { repoDir, loomworkDir };
}

describe('AC5: migration 0005 renames github.fieldIds keys to English', () => {
  it('supports --dry-run, renames Spanish keys keeping ids, and is idempotent', async () => {
    const { repoDir, loomworkDir } = await createRepoWithSpanishFieldIds();
    const headBefore = await git(loomworkDir, ['rev-parse', 'HEAD']);

    const dry = await runLw(['migrate', '--dry-run'], repoDir);
    expect(dry.stdout).toMatch(/dry-run/i);
    expect(dry.stdout).toContain('0005-english-github-fields');
    expect(dry.stdout).toContain('state');
    expect(await git(loomworkDir, ['rev-parse', 'HEAD'])).toBe(headBefore);

    const beforeCfg = parseYaml(
      await fs.readFile(path.join(loomworkDir, 'loomwork.yaml'), 'utf8'),
    ) as { github: { fieldIds: Record<string, string> } };
    expect(beforeCfg.github.fieldIds.estado).toBe('PVTSSF_estado');

    await runLw(['migrate'], repoDir);
    const headAfter = await git(loomworkDir, ['rev-parse', 'HEAD']);
    expect(headAfter).not.toBe(headBefore);

    const afterCfg = parseYaml(
      await fs.readFile(path.join(loomworkDir, 'loomwork.yaml'), 'utf8'),
    ) as { schemaVersion: number; github: { fieldIds: Record<string, string> } };
    expect(afterCfg.schemaVersion).toBe(4);
    expect(afterCfg.github.fieldIds).toEqual({
      state: 'PVTSSF_estado',
      phase: 'PVTSSF_fase',
      role: 'PVTSSF_agente',
      size: 'PVTSSF_tamano',
      priority: 'PVTSSF_prioridad',
      areas: 'PVTF_areas',
    });

    const check = await runLw(['check', '--json'], repoDir);
    expect((JSON.parse(check.stdout) as { ok: boolean }).ok).toBe(true);

    const second = await runLw(['migrate'], repoDir);
    expect(second.stdout).toMatch(/No changes|up to date/i);
    expect(await git(loomworkDir, ['rev-parse', 'HEAD'])).toBe(headAfter);
  });
});
