import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { runBacklogCheck } from '../check.ts';
import { BacklogService } from '../service.ts';
import { BacklogError } from '../../domain/errors.ts';
import type { ActorContext } from '../../domain/types.ts';
import { READY_SPEC } from '../../test-support/ready-spec.ts';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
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
  reason: 'test',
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
  reason: 'test',
};

const WORKER_OWN: ActorContext = {
  role: 'worker',
  tier: 'builder',
  actor: 'worker:builder',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: 'sess-agy',
  dispatchId: 'ctx_agy',
  terminalHandle: 'structworker_agy',
  orcaAgent: 'antigravity/gemini-4-hydrogen',
  reason: 'test',
};

const WORKER_OTHER: ActorContext = {
  role: 'worker',
  tier: 'solver',
  actor: 'worker:solver',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: 'sess-sonnet',
  dispatchId: 'ctx_sonnet',
  terminalHandle: 'structworker_sonnet',
  orcaAgent: 'claude/claude-sonnet-5-5',
  reason: 'test',
};

async function createRepoService(): Promise<{
  repoDir: string;
  backlogDir: string;
  opus: BacklogService;
  titular: BacklogService;
  workerOwn: BacklogService;
  workerOther: BacklogService;
}> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-sections-'));
  tempDirs.push(root);
  const repoDir = path.join(root, 'repo');
  await fs.mkdir(repoDir);
  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: repoDir });
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Repo\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: repoDir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir });

  let tick = 0;
  const now = () => new Date(Date.UTC(2026, 11, 7, 12, 0, tick++));

  const opus = new BacklogService({
    cwd: repoDir,
    actorOverride: OPUS,
    disablePush: true,
    now,
  });
  const initRes = await opus.init({ name: 'loomwork', prefix: 'LW', areas: ['core'] });

  return {
    repoDir,
    backlogDir: initRes.backlogDir,
    opus,
    titular: opus.asActor(TITULAR),
    workerOwn: opus.asActor(WORKER_OWN),
    workerOther: opus.asActor(WORKER_OTHER),
  };
}

describe('AC2: section ownership and history enforcement', () => {
  it('enforces Spec edit permissions and preserves Plan/Log/Report when Spec is edited', async () => {
    const { opus, titular, workerOwn, workerOther } = await createRepoService();
    await opus.create({
      title: 'Ownership test',
      type: 'feature',
      size: 'M',
      area: ['core'],
      body: READY_SPEC,
    });
    await opus.move('LW-0001', 'ready');
    await opus.assign('LW-0001', 'ctx_agy', 'sess-agy');
    await workerOwn.start('LW-0001');
    await workerOwn.plan('LW-0001', '- [ ] T1 Implement');
    await workerOwn.log('LW-0001', 'Planned T1');

    await expect(workerOwn.edit('LW-0001', { spec: 'Hijacked spec' })).rejects.toThrowError(
      BacklogError,
    );
    await expect(workerOther.edit('LW-0001', { spec: 'Hijacked spec' })).rejects.toThrowError(
      BacklogError,
    );

    const editedByOpus = await opus.edit('LW-0001', { spec: 'Updated spec by opus.' });
    expect(editedByOpus.ticket.sections.spec).toBe('Updated spec by opus.');
    expect(editedByOpus.ticket.sections.plan).toBe('- [ ] T1 Implement');
    expect(editedByOpus.ticket.sections.log).toContain('Planned T1');

    const editedByTitular = await titular.edit('LW-0001', { body: 'Updated spec by titular.' });
    expect(editedByTitular.ticket.sections.spec).toBe('Updated spec by titular.');
    expect(editedByTitular.ticket.sections.plan).toBe('- [ ] T1 Implement');
    expect((await opus.check()).ok).toBe(true);
  });

  it('enforces Plan and Task permissions across owner, orchestrator, own worker, and other worker/states', async () => {
    const { opus, titular, workerOwn, workerOther } = await createRepoService();
    await opus.create({
      spec: READY_SPEC,
      title: 'Plan ownership',
      type: 'feature',
      size: 'M',
      area: ['core'],
    });
    await opus.move('LW-0001', 'ready');
    await opus.assign('LW-0001', 'ctx_agy', 'sess-agy');

    // Ready state: worker cannot plan or toggle tasks; owner and opus can
    await expect(workerOwn.plan('LW-0001', '- [ ] T1 Too early')).rejects.toThrowError(
      BacklogError,
    );
    await expect(workerOther.plan('LW-0001', '- [ ] T1 Other')).rejects.toThrowError(BacklogError);
    await titular.plan('LW-0001', '- [ ] T1 Seeded by owner');
    await opus.task('LW-0001', 'T1', { done: true });

    // Planning state: own worker can plan and toggle tasks; other worker cannot
    await workerOwn.start('LW-0001');
    await workerOwn.plan('LW-0001', '- [ ] T1 First\n\nFree note.\n\n- [ ] T2 Second');
    await expect(workerOther.plan('LW-0001', '- [ ] T1 Steal')).rejects.toThrowError(BacklogError);
    await expect(workerOther.task('LW-0001', 'T1', { done: true })).rejects.toThrowError(
      BacklogError,
    );
    const afterDone = await workerOwn.task('LW-0001', 'T1', { done: true });
    expect(afterDone.ticket.sections.plan).toBe('- [x] T1 First\n\nFree note.\n\n- [ ] T2 Second');
    const afterUndone = await workerOwn.task('LW-0001', 'T1', { done: false });
    expect(afterUndone.ticket.sections.plan).toBe(
      '- [ ] T1 First\n\nFree note.\n\n- [ ] T2 Second',
    );

    // In-progress state: own worker can plan and toggle tasks
    await workerOwn.planSubmit('LW-0001');
    await workerOwn.task('LW-0001', 'T1', { done: true });
    await workerOwn.plan('LW-0001', '- [x] T1 First\n- [ ] T2 Updated');

    // Blocked / in-review states: worker cannot plan or toggle tasks; owner/opus still can
    await workerOwn.block('LW-0001', 'Need input');
    await expect(workerOwn.plan('LW-0001', '- [ ] T1 Blocked edit')).rejects.toThrowError(
      BacklogError,
    );
    await expect(workerOwn.task('LW-0001', 'T2', { done: true })).rejects.toThrowError(
      BacklogError,
    );
    await workerOwn.unblock('LW-0001');
    await workerOwn.report('LW-0001', 'All green.');
    await workerOwn.review('LW-0001', 10);
    await expect(workerOwn.plan('LW-0001', '- [ ] T1 In-review edit')).rejects.toThrowError(
      BacklogError,
    );
    await opus.task('LW-0001', 'T2', { done: true });

    const finalTicket = await opus.show('LW-0001');
    expect(finalTicket.frontmatter.history.some((h) => h.action === 'plan')).toBe(true);
    expect(finalTicket.frontmatter.history.some((h) => h.action === 'task')).toBe(true);
    expect((await opus.check()).ok).toBe(true);
  });

  it('enforces Log, Comment alias, and Report ownership rules', async () => {
    const { opus, titular, workerOwn, workerOther } = await createRepoService();
    await opus.create({
      spec: READY_SPEC,
      title: 'Log and Report',
      type: 'feature',
      size: 'M',
      area: ['core'],
    });
    await opus.move('LW-0001', 'ready');
    await opus.assign('LW-0001', 'ctx_agy', 'sess-agy');
    await workerOwn.start('LW-0001');

    // Log and comment alias: allowed for owner, opus, own worker; refused for other worker
    await expect(workerOther.log('LW-0001', 'Not mine')).rejects.toThrowError(BacklogError);
    await expect(workerOther.comment('LW-0001', 'Not mine')).rejects.toThrowError(BacklogError);

    await workerOwn.log('LW-0001', 'Worker log in planning');
    await workerOwn.comment('LW-0001', 'Worker comment alias');
    await opus.log('LW-0001', 'Opus note');
    await titular.log('LW-0001', 'Owner note');

    // Report: refused for own worker in planning; allowed in in-progress
    await expect(workerOwn.report('LW-0001', 'Too early')).rejects.toThrowError(BacklogError);
    await opus.report('LW-0001', 'Orchestrator draft report');
    await titular.report('LW-0001', 'Owner draft report');

    await workerOwn.plan('LW-0001', '- [ ] T1 Work');
    await workerOwn.planSubmit('LW-0001');
    await expect(workerOther.report('LW-0001', 'Other worker')).rejects.toThrowError(BacklogError);
    const withReport = await workerOwn.report('LW-0001', 'Final evidence table');
    expect(withReport.ticket.sections.report).toBe('Final evidence table');

    await workerOwn.review('LW-0001', 12);
    await expect(workerOwn.report('LW-0001', 'Edit after review')).rejects.toThrowError(
      BacklogError,
    );

    const shown = await opus.show('LW-0001');
    const logLines = shown.sections.log.split('\n');
    expect(logLines).toHaveLength(4);
    expect(logLines[0]).toMatch(
      /^- \d{4}-\d{2}-\d{2}T.* · worker:builder · Worker log in planning$/,
    );
    expect(logLines[1]).toMatch(/^- \d{4}-\d{2}-\d{2}T.* · worker:builder · Worker comment alias$/);
    expect(logLines[2]).toMatch(/^- \d{4}-\d{2}-\d{2}T.* · orchestrator · Opus note$/);
    expect(logLines[3]).toMatch(/^- \d{4}-\d{2}-\d{2}T.* · owner · Owner note$/);
    expect(shown.frontmatter.history.some((h) => h.action === 'log')).toBe(true);
    expect(shown.frontmatter.history.some((h) => h.action === 'report')).toBe(true);
    expect((await opus.check()).ok).toBe(true);
  });
});

describe('AC3: gates on plan-submit, review, task Tn, and check validation', () => {
  it('refuses plan-submit with empty or taskless Plan, review with empty Report, and unknown Tn', async () => {
    const { opus, workerOwn } = await createRepoService();
    await opus.create({
      spec: READY_SPEC,
      title: 'Gate checks',
      type: 'feature',
      size: 'M',
      area: ['core'],
    });
    await opus.move('LW-0001', 'ready');
    await opus.assign('LW-0001', 'ctx_agy', 'sess-agy');
    await workerOwn.start('LW-0001');

    // Empty Plan -> plan-submit refused
    await expect(workerOwn.planSubmit('LW-0001')).rejects.toThrowError(BacklogError);
    expect((await opus.show('LW-0001')).frontmatter.status).toBe('planning');

    // Free text without tasks -> plan-submit refused
    await workerOwn.plan('LW-0001', 'Just some prose without any checklist tasks.');
    await expect(workerOwn.planSubmit('LW-0001')).rejects.toThrowError(BacklogError);
    expect((await opus.show('LW-0001')).frontmatter.status).toBe('planning');

    // Invalid task ids -> plan refused
    await expect(
      workerOwn.plan('LW-0001', '- [ ] T2 Out of order\n- [ ] T1 First'),
    ).rejects.toThrowError(BacklogError);
    await expect(workerOwn.plan('LW-0001', '- [ ] T1 Dup\n- [ ] T1 Again')).rejects.toThrowError(
      BacklogError,
    );

    // Valid plan -> unknown Tn refused, valid Tn + planSubmit succeed
    await workerOwn.plan('LW-0001', '- [ ] T1 Valid task');
    await expect(workerOwn.task('LW-0001', 'T99', { done: true })).rejects.toThrowError(
      BacklogError,
    );
    await workerOwn.planSubmit('LW-0001');
    expect((await opus.show('LW-0001')).frontmatter.status).toBe('in-progress');

    // Empty Report -> review refused
    await expect(workerOwn.review('LW-0001', 25)).rejects.toThrowError(BacklogError);
    expect((await opus.show('LW-0001')).frontmatter.status).toBe('in-progress');

    // Non-empty Report -> review succeeds
    await workerOwn.report('LW-0001', 'All tests green.');
    await workerOwn.review('LW-0001', 25);
    expect((await opus.show('LW-0001')).frontmatter.status).toBe('in-review');
  });

  it('validates section order, task ids, log format, and warns on done ticket with unchecked tasks', async () => {
    const { backlogDir, opus, titular, workerOwn } = await createRepoService();
    await opus.create({
      spec: READY_SPEC,
      title: 'Check validation',
      type: 'feature',
      size: 'S',
      area: ['core'],
    });
    await opus.move('LW-0001', 'ready');
    await opus.assign('LW-0001', 'ctx_agy', 'sess-agy');
    await workerOwn.start('LW-0001');
    await workerOwn.plan('LW-0001', '- [x] T1 Done\n- [ ] T2 Still open');
    await workerOwn.planSubmit('LW-0001');
    await workerOwn.report('LW-0001', 'Done with partial tasks');
    await workerOwn.review('LW-0001', 30);
    await titular.move('LW-0001', 'done');

    const withWarning = await runBacklogCheck(backlogDir);
    expect(withWarning.ok).toBe(true);
    expect(withWarning.issues).toEqual([]);
    expect(withWarning.warnings).toHaveLength(1);
    expect(withWarning.warnings[0]?.ticketId).toBe('LW-0001');

    // Corrupt section order on disk -> error
    const ticketPath = path.join(backlogDir, 'tickets', 'LW-0001.md');
    const validRaw = await fs.readFile(ticketPath, 'utf8');
    await fs.writeFile(
      ticketPath,
      validRaw
        .replace('## Plan', '## TEMP_PLAN')
        .replace('## Log', '## Plan')
        .replace('## TEMP_PLAN', '## Log'),
      'utf8',
    );
    const badOrder = await runBacklogCheck(backlogDir);
    expect(badOrder.ok).toBe(false);
    expect(badOrder.issues.length).toBeGreaterThan(0);

    // Corrupt task ids -> error
    await fs.writeFile(
      ticketPath,
      validRaw.replace('- [ ] T2 Still open', '- [ ] T1 Duplicate id'),
      'utf8',
    );
    const badPlan = await runBacklogCheck(backlogDir);
    expect(badPlan.ok).toBe(false);

    // Corrupt log line -> error
    await fs.writeFile(
      ticketPath,
      validRaw.replace('## Log\n', '## Log\n\nMalformed log line without timestamp\n'),
      'utf8',
    );
    const badLog = await runBacklogCheck(backlogDir);
    expect(badLog.ok).toBe(false);
  });
});
