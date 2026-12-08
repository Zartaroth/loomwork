import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BacklogError,
  BacklogService,
  parseEpic,
  serializeEpic,
  type ActorContext,
  type Epic,
} from '../../../index.ts';
import { FIVOLD_INIT_OPTIONS } from '../../../test-support/fivold.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

async function createTempRepo(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'loomwork-epics-'));
  tempRoots.push(root);
  await git(root, ['init', '-b', 'develop']);
  await git(root, ['config', 'user.name', 'Test User']);
  await git(root, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(root, 'README.md'), '# Epics Test\n', 'utf8');
  await git(root, ['add', 'README.md']);
  await git(root, ['commit', '-m', 'chore: init']);
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const TITULAR: ActorContext = {
  role: 'owner',
  tier: null,
  actor: 'owner',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'test-owner',
};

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
  reason: 'test-orchestrator',
};

const AGY: ActorContext = {
  role: 'worker',
  tier: 'builder',
  actor: 'worker:builder',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: 'sess-agy',
  dispatchId: 'ctx_agy',
  terminalHandle: 'term_agy',
  orcaAgent: 'antigravity/gemini-4-hydrogen',
  reason: 'test-worker',
};

describe('Epics acceptance criteria (LW-0006)', () => {
  it('AC1: epic codec round-trip is lossless and stable; ids allocate as EPIC-01, EPIC-02, and a discarded epic id is not reused', async () => {
    const epic: Epic = {
      frontmatter: {
        id: 'EPIC-01',
        title: 'Core epics support',
        phase: 1,
        sdd: 'docs/sdd/04-backlog-model.md#41-hierarchy',
        status: 'open',
        created: { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator' },
        history: [
          { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'open' },
        ],
      },
      body: '## Goal\n\nGroup tickets under optional epics.\n\n## Scope\n\n- core\n- plugin\n',
    };

    const first = serializeEpic(epic);
    const parsed = parseEpic(first);
    const second = serializeEpic(parsed);
    expect(parsed).toEqual(epic);
    expect(second).toBe(first);

    const scrambled = `---
status: open
title: Scrambled epic
id: EPIC-07
history:
  - action: create
    to: open
    by: owner
    at: 2026-12-07T10:00:00.000Z
created:
  by: owner
  at: 2026-12-07T10:00:00.000Z
---
`;
    const parsedScrambled = parseEpic(scrambled);
    expect(parsedScrambled.body).toBe('');
    expect(serializeEpic(parseEpic(serializeEpic(parsedScrambled)))).toBe(
      serializeEpic(parsedScrambled),
    );

    const repoDir = await createTempRepo();
    const opus = new BacklogService({ cwd: repoDir, actorOverride: OPUS, disablePush: true });
    await opus.init(FIVOLD_INIT_OPTIONS);

    const e1 = await opus.createEpic({
      title: 'First epic',
      phase: 1,
      sdd: 'docs/sdd/04-backlog-model.md#41-hierarchy',
      body: '## Goal\n\nFirst goal.\n',
    });
    expect(e1.epic.frontmatter.id).toBe('EPIC-01');
    expect(existsSync(path.join(repoDir, '.loomwork', 'epics', 'EPIC-01.md'))).toBe(true);
    expect((await fs.readFile(path.join(repoDir, '.loomwork', 'next-id'), 'utf8')).trim()).toBe(
      '1',
    );

    const e2 = await opus.createEpic({ title: 'Second epic' });
    expect(e2.epic.frontmatter.id).toBe('EPIC-02');

    await opus.discardEpic('EPIC-02', 'No longer needed');
    const e3 = await opus.createEpic({ title: 'Third epic' });
    expect(e3.epic.frontmatter.id).toBe('EPIC-03');
  });

  it('AC2: owner and orchestrator can run every epic command and set --epic; worker is refused for all of them and proposal inherits parent epic', async () => {
    const repoDir = await createTempRepo();
    const titular = new BacklogService({ cwd: repoDir, actorOverride: TITULAR, disablePush: true });
    const opus = new BacklogService({ cwd: repoDir, actorOverride: OPUS, disablePush: true });
    const agy = new BacklogService({ cwd: repoDir, actorOverride: AGY, disablePush: true });
    await opus.init(FIVOLD_INIT_OPTIONS);

    const createdByTitular = await titular.createEpic({ title: 'Titular epic', phase: 0 });
    expect(createdByTitular.epic.frontmatter.id).toBe('EPIC-01');

    const editedByOpus = await opus.editEpic('EPIC-01', { title: 'Updated epic title' });
    expect(editedByOpus.epic.frontmatter.title).toBe('Updated epic title');

    expect((await titular.listEpics()).map((e) => e.epic.frontmatter.id)).toEqual(['EPIC-01']);
    expect((await opus.showEpic('EPIC-01')).epic.frontmatter.title).toBe('Updated epic title');

    await expect(agy.createEpic({ title: 'Worker epic' })).rejects.toThrowError(BacklogError);
    await expect(agy.editEpic('EPIC-01', { title: 'Hacked' })).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });
    await expect(agy.listEpics()).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    await expect(agy.showEpic('EPIC-01')).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    await expect(agy.closeEpic('EPIC-01')).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    await expect(agy.discardEpic('EPIC-01', 'nope')).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });
    await expect(agy.reopenEpic('EPIC-01')).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

    const parentRes = await opus.create({
      title: 'Parent ticket',
      type: 'feature',
      phase: 1,
      area: ['api'],
      epic: 'EPIC-01',
      spec: '## Objetivo\nWork\n\n### Hecho cuando\n- [ ] AC1\n',
    });
    const parentId = parentRes.ticket.frontmatter.id;
    expect(parentRes.ticket.frontmatter.epic).toBe('EPIC-01');

    await expect(
      agy.create({ title: 'Nope', type: 'feature', area: ['api'], epic: 'EPIC-01' }),
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    await expect(agy.edit(parentId, { epic: null })).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });

    await opus.assign(parentId, AGY.dispatchId ?? 'ctx_agy', AGY.sessionId);
    await expect(
      agy.propose({ parent: parentId, type: 'bug', title: 'Bad override', epic: 'EPIC-01' }),
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

    const proposal = await agy.propose({
      parent: parentId,
      type: 'bug',
      title: 'Inherited epic bug',
    });
    expect(proposal.ticket.frontmatter.epic).toBe('EPIC-01');

    await opus.edit(proposal.ticket.frontmatter.id, { epic: null });
    const cleared = await opus.show(proposal.ticket.frontmatter.id);
    expect(cleared.frontmatter.epic).toBeUndefined();

    await opus.discard(proposal.ticket.frontmatter.id, 'cleanup');
    await opus.discard(parentId, 'cleanup');
    await titular.closeEpic('EPIC-01');
    await opus.reopenEpic('EPIC-01');
    await titular.discardEpic('EPIC-01', 'done testing');
  });
});
