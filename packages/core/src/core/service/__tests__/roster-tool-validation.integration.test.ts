import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogError, type ActorContext } from '../../../domain/index.ts';
import { FIVOLD_INIT_OPTIONS } from '../../../test-support/fivold.ts';
import { BacklogService } from '../service.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const OPUS: ActorContext = {
  role: 'orchestrator',
  tier: null,
  actor: 'orchestrator',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: 'sess-opus',
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: 'claude/claude-opus-5-5',
  reason: 'test',
};

async function createRepo(): Promise<{ repoDir: string; service: BacklogService }> {
  const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-roster-tool-'));
  tempRoots.push(repoDir);
  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: repoDir });
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Repo\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: repoDir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir });
  const service = new BacklogService({ cwd: repoDir, actorOverride: OPUS, disablePush: true });
  await service.init(FIVOLD_INIT_OPTIONS);
  return { repoDir, service };
}

async function commitCount(repoDir: string): Promise<number> {
  const { stdout } = await execFileAsync('git', ['rev-list', '--count', 'HEAD'], {
    cwd: path.join(repoDir, '.loomwork'),
  });
  return Number(stdout.trim());
}

async function rejection(promise: Promise<unknown>): Promise<BacklogError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(BacklogError);
    return error as BacklogError;
  }
  throw new Error('expected the call to be rejected');
}

describe('AC2: config set refuses an unknown roster tool', () => {
  it('AC2: roster.<role> with an unknown tool lists the known tools plus manual and commits nothing', async () => {
    const { repoDir, service } = await createRepo();
    const before = await commitCount(repoDir);
    const yamlBefore = await fs.readFile(path.join(repoDir, '.loomwork/loomwork.yaml'), 'utf8');

    const error = await rejection(service.configSet('roster.orchestrator', { tool: 'noexiste' }));

    expect(error.message).toContain('noexiste');
    for (const known of ['claude', 'codex', 'cursor', 'antigravity', 'gemini', 'manual']) {
      expect(error.message).toContain(known);
    }
    expect(await commitCount(repoDir)).toBe(before);
    expect(await fs.readFile(path.join(repoDir, '.loomwork/loomwork.yaml'), 'utf8')).toBe(
      yamlBefore,
    );
  });

  it('AC2: roster and roster.<role>.tool are checked too, and a whole bad roster is refused', async () => {
    const { repoDir, service } = await createRepo();
    const before = await commitCount(repoDir);

    const wholeRoster = await rejection(
      service.configSet('roster', { orchestrator: { tool: 'claude' }, builder: { tool: 'vim' } }),
    );
    expect(wholeRoster.message).toContain('vim');
    const leaf = await rejection(service.configSet('roster.orchestrator.tool', 'noexiste'));
    expect(leaf.message).toContain('noexiste');

    expect(await commitCount(repoDir)).toBe(before);
  });

  it('AC2: known tools are accepted in any letter case, and so is manual', async () => {
    const { service } = await createRepo();
    await service.configSet('roster.orchestrator', { tool: 'Cursor' });
    await service.configSet('roster.reviewer', { tool: 'manual' });
    const roster = (await service.getConfig()).roster;
    expect(roster.orchestrator?.tool).toBe('Cursor');
    expect(roster.reviewer?.tool).toBe('manual');
  });
});

describe('AC3: an unknown tool already in the file still loads', () => {
  it('AC3: the config loads, and keys that do not touch the tool can still be set', async () => {
    const { repoDir, service } = await createRepo();
    const file = path.join(repoDir, '.loomwork/loomwork.yaml');
    const yaml = await fs.readFile(file, 'utf8');
    await fs.writeFile(file, yaml.replace(/tool: \w+/, 'tool: noexiste'), 'utf8');
    await execFileAsync('git', ['commit', '-am', 'test: unknown tool'], {
      cwd: path.join(repoDir, '.loomwork'),
    });

    const config = await service.getConfig();
    expect(Object.values(config.roster).map((entry) => entry.tool)).toContain('noexiste');
    await service.configSet('roster.orchestrator.model', 'some-model');
  });
});
