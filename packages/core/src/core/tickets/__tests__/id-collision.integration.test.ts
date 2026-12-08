import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService, type ActorContext } from '../../../index.ts';
import { FIVOLD_INIT_OPTIONS } from '../../../test-support/fivold.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

async function createTempRepo(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'loomwork-id-collision-'));
  tempRoots.push(root);
  await git(root, ['init', '-b', 'develop']);
  await git(root, ['config', 'user.name', 'Test User']);
  await git(root, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(root, 'README.md'), '# Id collision\n', 'utf8');
  await git(root, ['add', 'README.md']);
  await git(root, ['commit', '-m', 'chore: init']);
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const OPUS: ActorContext = {
  role: 'orchestrator',
  tier: null,
  actor: 'orchestrator',
  ownedTicketId: null,
  rule: 'orca-session',
  worktree: null,
  sessionId: 'sess-opus',
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: 'claude/claude-opus-5-5',
  reason: 'test-opus',
};

interface Fixture {
  repoDir: string;
  backlogDir: string;
  opus: BacklogService;
}

async function setup(): Promise<Fixture> {
  const repoDir = await createTempRepo();
  const opus = new BacklogService({ cwd: repoDir, actorOverride: OPUS, disablePush: true });
  await opus.init(FIVOLD_INIT_OPTIONS);
  return { repoDir, backlogDir: path.join(repoDir, '.loomwork'), opus };
}

async function snapshot(backlogDir: string) {
  return {
    head: await git(backlogDir, ['rev-parse', 'HEAD']),
    nextId: (await fs.readFile(path.join(backlogDir, 'next-id'), 'utf8')).trim(),
    status: await git(backlogDir, ['status', '--porcelain']),
    ticket: await fs.readFile(path.join(backlogDir, 'tickets', 'FIV-0001.md'), 'utf8'),
  };
}

async function pointNextIdAtFirstTicket(backlogDir: string): Promise<void> {
  // Simulates a manual edit or a bad merge of the `loomwork` branch, already committed.
  await fs.writeFile(path.join(backlogDir, 'next-id'), '1\n', 'utf8');
  await git(backlogDir, ['add', 'next-id']);
  await git(backlogDir, ['commit', '-m', 'test: rewind next-id']);
}

describe('create and propose refuse to overwrite an existing ticket (LW-0028)', () => {
  it('AC1: create is refused with ID_COLLISION when next-id points at an existing ticket', async () => {
    const { backlogDir, opus } = await setup();
    await opus.create({ title: 'Original', type: 'feature', phase: 1, area: ['api'] });
    await pointNextIdAtFirstTicket(backlogDir);
    const before = await snapshot(backlogDir);

    const attempt = opus.create({ title: 'Intruder', type: 'feature', phase: 1, area: ['api'] });
    await expect(attempt).rejects.toMatchObject({ code: 'ID_COLLISION' });
    await expect(attempt).rejects.toThrow(/tickets\/FIV-0001\.md/);
    await expect(attempt).rejects.toThrow(/check/);
    expect(await snapshot(backlogDir)).toEqual(before);
  });

  it('AC2: propose is refused with ID_COLLISION when next-id points at an existing ticket', async () => {
    const { backlogDir, opus } = await setup();
    await opus.create({ title: 'Parent', type: 'feature', phase: 1, area: ['api'] });
    await pointNextIdAtFirstTicket(backlogDir);
    const before = await snapshot(backlogDir);

    const attempt = opus.propose({ parent: 'FIV-0001', type: 'bug', title: 'Intruder' });
    await expect(attempt).rejects.toMatchObject({ code: 'ID_COLLISION' });
    await expect(attempt).rejects.toThrow(/tickets\/FIV-0001\.md/);
    expect(await snapshot(backlogDir)).toEqual(before);
  });
});
