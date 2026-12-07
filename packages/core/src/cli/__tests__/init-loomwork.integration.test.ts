import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const LW_SCRIPT = path.join(ROOT_DIR, 'scripts/lw.mjs');
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function makeRepo(folder = 'demo-app'): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-init-v1-'));
  tempRoots.push(root);
  const repoDir = path.join(root, folder);
  await fs.mkdir(repoDir);
  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: repoDir });
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Demo\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: repoDir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir });
  return repoDir;
}

function runLw(args: string[], cwd: string) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    INIT_CWD: cwd,
    BACKLOG_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_PUSH: '1',
  };
  for (const key of ['ORCA_AGENT_SESSION_ID', 'ORCA_TERMINAL_HANDLE', 'VITEST']) {
    delete env[key];
  }
  return execFileAsync(process.execPath, [LW_SCRIPT, ...args], { cwd, env, encoding: 'utf8' });
}

describe('AC5: init writes loomwork.yaml v1 on loomwork branch in .loomwork/', () => {
  it('writes loomwork.yaml v1 with --language and --roster on branch loomwork in .loomwork/', async () => {
    const repoDir = await makeRepo('mi-proyecto');
    const rosterFile = path.join(path.dirname(repoDir), 'r.yaml');
    await fs.writeFile(
      rosterFile,
      [
        'orchestrator:',
        '  tool: claude',
        '  model: claude-opus-5-5',
        'builder:',
        '  tool: antigravity',
        '  model: gemini-4-hydrogen-high',
        'solver:',
        '  tool: claude',
        '  model: claude-sonnet-5-5',
        '  effort: medium',
        'runner:',
        '  tool: claude',
        '  model: claude-haiku-5-5',
        '  effort: low',
        '',
      ].join('\n'),
      'utf8',
    );

    await runLw(['init', '--language', 'es', '--roster', rosterFile], repoDir);

    const loomworkDir = path.join(repoDir, '.loomwork');
    const configPath = path.join(loomworkDir, 'loomwork.yaml');
    expect(existsSync(configPath)).toBe(true);
    expect(existsSync(path.join(repoDir, '.backlog'))).toBe(false);

    const { stdout: branches } = await execFileAsync('git', ['branch', '--list', 'loomwork'], {
      cwd: repoDir,
      encoding: 'utf8',
    });
    expect(branches).toContain('loomwork');

    const config = parseYaml(await fs.readFile(configPath, 'utf8')) as Record<string, unknown>;
    expect(config.schemaVersion).toBe(2);
    expect(config.version).toBeUndefined();
    expect(config.project).toMatchObject({ name: 'mi-proyecto', language: 'es' });
    expect(config.orca).toEqual({});
    expect(config.roster).toEqual({
      orchestrator: { tool: 'claude', model: 'claude-opus-5-5' },
      builder: { tool: 'antigravity', model: 'gemini-4-hydrogen-high' },
      solver: { tool: 'claude', model: 'claude-sonnet-5-5', effort: 'medium' },
      runner: { tool: 'claude', model: 'claude-haiku-5-5', effort: 'low' },
    });
  });

  it('defaults to language "en" and manual roster when options are omitted, and accepts wrapped roster YAML', async () => {
    const repoDefault = await makeRepo('plain-app');
    await runLw(['init'], repoDefault);

    const defaultConfig = parseYaml(
      await fs.readFile(path.join(repoDefault, '.loomwork', 'loomwork.yaml'), 'utf8'),
    ) as Record<string, unknown>;
    expect(defaultConfig.schemaVersion).toBe(2);
    expect((defaultConfig.project as Record<string, unknown>).language).toBe('en');
    expect(defaultConfig.roster).toEqual({
      orchestrator: { tool: 'manual' },
      builder: { tool: 'manual' },
      solver: { tool: 'manual' },
      runner: { tool: 'manual' },
    });

    const repoWrapped = await makeRepo('wrapped-app');
    const wrappedRosterFile = path.join(path.dirname(repoWrapped), 'wrapped-r.yaml');
    await fs.writeFile(
      wrappedRosterFile,
      [
        'roster:',
        '  orchestrator: { tool: codex }',
        '  builder: { tool: cursor }',
        '  solver: { tool: copilot }',
        '  runner: { tool: manual }',
        '',
      ].join('\n'),
      'utf8',
    );
    await runLw(['init', '--roster', wrappedRosterFile], repoWrapped);

    const wrappedConfig = parseYaml(
      await fs.readFile(path.join(repoWrapped, '.loomwork', 'loomwork.yaml'), 'utf8'),
    ) as Record<string, unknown>;
    expect(wrappedConfig.roster).toEqual({
      orchestrator: { tool: 'codex' },
      builder: { tool: 'cursor' },
      solver: { tool: 'copilot' },
      runner: { tool: 'manual' },
    });
  });
});
