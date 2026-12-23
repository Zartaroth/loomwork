import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BacklogError,
  BacklogService,
  serializeEpic,
  type ActorContext,
  type Epic,
  type TicketId,
} from '../../../index.ts';
import { FIVOLD_INIT_OPTIONS } from '../../../test-support/fivold.ts';
import { READY_SPEC } from '../../../test-support/ready-spec.ts';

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

const SISTEMA: ActorContext = {
  role: 'system',
  tier: null,
  actor: 'system',
  ownedTicketId: null,
  rule: 'system',
  worktree: null,
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'test-system',
};

async function moveTicketToDone(
  repoDir: string,
  id: TicketId,
  pr: number,
  plan = '- [x] T1 Complete work',
): Promise<void> {
  const opus = new BacklogService({ cwd: repoDir, actorOverride: OPUS, disablePush: true });
  const agy = new BacklogService({ cwd: repoDir, actorOverride: AGY, disablePush: true });
  const sistema = new BacklogService({ cwd: repoDir, actorOverride: SISTEMA, disablePush: true });

  await opus.edit(id, { spec: READY_SPEC });
  await opus.move(id, 'ready');
  await opus.assign(id, AGY.dispatchId ?? 'ctx_agy', AGY.sessionId);
  await agy.start(id);
  await agy.plan(id, plan);
  await agy.planSubmit(id);
  await agy.report(id, 'All checks green.');
  await agy.review(id, pr);
  await sistema.move(id, 'done');
}

describe('Epics lifecycle gates & progress (LW-0006 AC3, AC4)', () => {
  it('AC3: epic close, --epic to closed/discarded epic, and epic discard gates', async () => {
    const repoDir = await createTempRepo();
    const opus = new BacklogService({ cwd: repoDir, actorOverride: OPUS, disablePush: true });
    await opus.init(FIVOLD_INIT_OPTIONS);

    await opus.createEpic({ title: 'Gate epic 1' });
    await opus.createEpic({ title: 'Gate epic 2' });

    const t1 = (
      await opus.create({
        title: 'Ticket 1',
        type: 'feature',
        phase: 1,
        area: ['api'],
        size: 'S',
        epic: 'EPIC-01',
      })
    ).ticket.frontmatter.id;
    const t2 = (
      await opus.create({
        title: 'Ticket 2',
        type: 'feature',
        phase: 1,
        area: ['api'],
        size: 'S',
        epic: 'EPIC-01',
      })
    ).ticket.frontmatter.id;
    const t3 = (
      await opus.create({
        title: 'Ticket 3',
        type: 'feature',
        phase: 1,
        area: ['api'],
        size: 'S',
        epic: 'EPIC-02',
      })
    ).ticket.frontmatter.id;

    await expect(opus.closeEpic('EPIC-01')).rejects.toThrowError(BacklogError);

    await moveTicketToDone(repoDir, t1, 10);
    await expect(opus.closeEpic('EPIC-01')).rejects.toThrowError(BacklogError);

    await opus.discard(t2, 'not needed');
    const closed = await opus.closeEpic('EPIC-01');
    expect(closed.epic.frontmatter.status).toBe('closed');

    await expect(
      opus.create({ title: 'Into closed', type: 'feature', area: ['api'], epic: 'EPIC-01' }),
    ).rejects.toThrowError(BacklogError);
    await expect(opus.edit(t3, { epic: 'EPIC-01' })).rejects.toThrowError(BacklogError);

    await expect(opus.discardEpic('EPIC-02', 'has open ticket')).rejects.toThrowError(BacklogError);

    await opus.discard(t3, 'discarded');
    const discarded = await opus.discardEpic('EPIC-02', 'all discarded');
    expect(discarded.epic.frontmatter.status).toBe('discarded');

    await opus.reopenEpic('EPIC-01');
    await expect(opus.discardEpic('EPIC-01', 'has done ticket')).rejects.toThrowError(BacklogError);

    await expect(
      opus.create({ title: 'Into discarded', type: 'feature', area: ['api'], epic: 'EPIC-02' }),
    ).rejects.toThrowError(BacklogError);
  });

  it('AC4: progress counts done over non-discarded; check errors on unknown epic or filename mismatch and warns on complete open epic', async () => {
    const repoDir = await createTempRepo();
    const opus = new BacklogService({ cwd: repoDir, actorOverride: OPUS, disablePush: true });
    await opus.init(FIVOLD_INIT_OPTIONS);

    await opus.createEpic({ title: 'Progress epic' });
    await opus.createEpic({ title: 'Other epic' });

    const t1 = (
      await opus.create({
        title: 'Done 1',
        type: 'feature',
        phase: 1,
        area: ['api'],
        size: 'S',
        epic: 'EPIC-01',
      })
    ).ticket.frontmatter.id;
    const t2 = (
      await opus.create({
        title: 'Done 2',
        type: 'feature',
        phase: 1,
        area: ['api'],
        size: 'S',
        epic: 'EPIC-01',
      })
    ).ticket.frontmatter.id;
    const t3 = (
      await opus.create({
        title: 'Open 3',
        type: 'feature',
        phase: 1,
        area: ['api'],
        size: 'S',
        epic: 'EPIC-01',
      })
    ).ticket.frontmatter.id;
    const t4 = (
      await opus.create({
        title: 'Discarded 4',
        type: 'feature',
        phase: 1,
        area: ['api'],
        size: 'S',
        epic: 'EPIC-01',
      })
    ).ticket.frontmatter.id;
    const other = (
      await opus.create({
        title: 'Other ticket',
        type: 'feature',
        phase: 1,
        area: ['api'],
        size: 'S',
        epic: 'EPIC-02',
      })
    ).ticket.frontmatter.id;

    await moveTicketToDone(repoDir, t1, 21);
    await moveTicketToDone(repoDir, t2, 22);
    await opus.discard(t4, 'dropped');

    const listed = await opus.list({ epic: 'EPIC-01' });
    expect(listed.map((t) => t.id)).toEqual([t1, t2, t3, t4]);
    expect(listed.map((t) => t.id)).not.toContain(other);

    const detailMid = await opus.showEpic('EPIC-01');
    expect(detailMid.progress).toEqual({ done: 2, total: 3 });

    const cleanCheck = await opus.check();
    expect(cleanCheck.ok).toBe(true);
    expect(cleanCheck.warnings.some((w) => w.code === 'EPIC_READY_TO_CLOSE')).toBe(false);

    await moveTicketToDone(repoDir, t3, 23);
    const detailDone = await opus.showEpic('EPIC-01');
    expect(detailDone.progress).toEqual({ done: 3, total: 3 });

    const readyCheck = await opus.check();
    expect(readyCheck.ok).toBe(true);
    expect(
      readyCheck.warnings.some((w) => w.code === 'EPIC_READY_TO_CLOSE' && w.epicId === 'EPIC-01'),
    ).toBe(true);

    // Corrupt ticket to point to unknown epic
    const ticketPath = path.join(repoDir, '.loomwork', 'tickets', `${other}.md`);
    const rawTicket = await fs.readFile(ticketPath, 'utf8');
    await fs.writeFile(ticketPath, rawTicket.replace('epic: EPIC-02', 'epic: EPIC-99'), 'utf8');

    const unknownEpicCheck = await opus.check();
    expect(unknownEpicCheck.ok).toBe(false);
    expect(
      unknownEpicCheck.issues.some((i) => i.code === 'MISSING_EPIC' && i.ticketId === other),
    ).toBe(true);

    // Restore ticket and create filename-mismatched epic
    await fs.writeFile(ticketPath, rawTicket, 'utf8');
    const mismatchedEpic: Epic = {
      frontmatter: {
        id: 'EPIC-06',
        title: 'Mismatched file',
        status: 'open',
        created: { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator' },
        history: [
          { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'open' },
        ],
      },
      body: '',
    };
    await fs.writeFile(
      path.join(repoDir, '.loomwork', 'epics', 'EPIC-05.md'),
      serializeEpic(mismatchedEpic),
      'utf8',
    );

    const mismatchCheck = await opus.check();
    expect(mismatchCheck.ok).toBe(false);
    expect(mismatchCheck.issues.some((i) => i.code === 'EPIC_FILENAME_MISMATCH')).toBe(true);
  });
});
