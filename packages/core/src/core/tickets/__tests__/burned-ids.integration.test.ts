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
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'loomwork-burned-ids-'));
  tempRoots.push(root);
  await git(root, ['init', '-b', 'develop']);
  await git(root, ['config', 'user.name', 'Test User']);
  await git(root, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(root, 'README.md'), '# Burned ids\n', 'utf8');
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
  };
}

async function installFailingPreCommitHook(backlogDir: string): Promise<() => Promise<void>> {
  const hooksDir = (await git(backlogDir, ['rev-parse', '--git-path', 'hooks'])).trim();
  const absHooksDir = path.resolve(backlogDir, hooksDir);
  await fs.mkdir(absHooksDir, { recursive: true });
  const hookPath = path.join(absHooksDir, 'pre-commit');
  await fs.writeFile(hookPath, '#!/bin/sh\nexit 1\n', { encoding: 'utf8', mode: 0o755 });
  return () => fs.rm(hookPath, { force: true });
}

describe('ticket ids are not burned by failed creates (LW-0026)', () => {
  it('AC1: a create that fails validation leaves next-id, HEAD and the tree untouched', async () => {
    const { backlogDir, opus } = await setup();
    const first = await opus.create({ title: 'First', type: 'feature', phase: 1, area: ['api'] });
    expect(first.ticket.frontmatter.id).toBe('FIV-0001');
    const before = await snapshot(backlogDir);

    // Missing dependency.
    await expect(
      opus.create({ title: 'Bad dep', type: 'feature', phase: 1, deps: ['FIV-0099'] }),
    ).rejects.toMatchObject({ code: 'TICKET_NOT_FOUND' });
    expect(await snapshot(backlogDir)).toEqual(before);

    // Schema violation (empty title).
    await expect(opus.create({ title: '   ', type: 'feature', phase: 1 })).rejects.toMatchObject({
      code: 'INVALID_TICKET',
    });
    expect(await snapshot(backlogDir)).toEqual(before);

    // Config violation (unknown area).
    await expect(
      opus.create({ title: 'Bad area', type: 'feature', phase: 1, area: ['nope' as never] }),
    ).rejects.toThrow();
    expect(await snapshot(backlogDir)).toEqual(before);

    const next = await opus.create({ title: 'Second', type: 'feature', phase: 1, area: ['api'] });
    expect(next.ticket.frontmatter.id).toBe('FIV-0002');
    expect((await fs.readFile(path.join(backlogDir, 'next-id'), 'utf8')).trim()).toBe('3');
  });

  it('AC1: a create whose commit fails restores next-id and removes the ticket file', async () => {
    const { backlogDir, opus } = await setup();
    await opus.create({ title: 'First', type: 'feature', phase: 1, area: ['api'] });
    const before = await snapshot(backlogDir);

    const removeHook = await installFailingPreCommitHook(backlogDir);
    await expect(
      opus.create({ title: 'Rejected', type: 'feature', phase: 1, area: ['api'] }),
    ).rejects.toThrow();
    await removeHook();
    expect(await snapshot(backlogDir)).toEqual(before);

    const next = await opus.create({ title: 'Second', type: 'feature', phase: 1, area: ['api'] });
    expect(next.ticket.frontmatter.id).toBe('FIV-0002');
  });

  it('AC2: a propose that fails validation does not burn the id', async () => {
    const { backlogDir, opus } = await setup();
    await opus.create({ title: 'Parent', type: 'feature', phase: 1, area: ['api'] });
    const before = await snapshot(backlogDir);

    await expect(
      opus.propose({ parent: 'FIV-0099', type: 'bug', title: 'Orphan' }),
    ).rejects.toMatchObject({ code: 'TICKET_NOT_FOUND' });
    expect(await snapshot(backlogDir)).toEqual(before);

    await expect(
      opus.propose({ parent: 'FIV-0001', type: 'bug', title: '' }),
    ).rejects.toMatchObject({ code: 'INVALID_TICKET' });
    expect(await snapshot(backlogDir)).toEqual(before);

    const removeHook = await installFailingPreCommitHook(backlogDir);
    await expect(
      opus.propose({ parent: 'FIV-0001', type: 'bug', title: 'Rejected' }),
    ).rejects.toThrow();
    await removeHook();
    expect(await snapshot(backlogDir)).toEqual(before);

    const proposal = await opus.propose({ parent: 'FIV-0001', type: 'bug', title: 'Real bug' });
    expect(proposal.ticket.frontmatter.id).toBe('FIV-0002');
  });

  it('AC3: concurrent creates get distinct, consecutive ids', async () => {
    const { backlogDir, opus } = await setup();
    const other = new BacklogService({
      cwd: path.dirname(backlogDir),
      actorOverride: OPUS,
      disablePush: true,
    });
    const results = await Promise.all([
      opus.create({ title: 'A', type: 'feature', phase: 1, area: ['api'] }),
      other.create({ title: 'B', type: 'feature', phase: 1, area: ['api'] }),
      opus.create({ title: 'C', type: 'feature', phase: 1, area: ['api'] }),
    ]);
    const ids = results.map((r) => r.ticket.frontmatter.id).sort();
    expect(ids).toEqual(['FIV-0001', 'FIV-0002', 'FIV-0003']);
    expect((await fs.readFile(path.join(backlogDir, 'next-id'), 'utf8')).trim()).toBe('4');
    expect(await git(backlogDir, ['status', '--porcelain'])).toBe('');
  });
});
