import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService, type ActorContext } from '@loomwork/core';
import { FIVOLD_INIT_OPTIONS } from '../../../../core/src/test-support/fivold.ts';
import { READY_SPEC } from '../../../../core/src/test-support/ready-spec.ts';
import { runGithubSync, runGithubSyncInit } from '../../sync/index.ts';
import { FakeGitHubPort } from '../../test-support/fake-github-port.ts';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

async function createInitializedRepo(): Promise<{ mainDir: string; service: BacklogService }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'backlog-gh-pr-'));
  tempDirs.push(root);

  const mainDir = path.join(root, 'repo');
  await fs.mkdir(mainDir, { recursive: true });
  await git(mainDir, ['init', '-b', 'develop']);
  await git(mainDir, ['config', 'user.name', 'Test User']);
  await git(mainDir, ['config', 'user.email', 'test@fivold.local']);
  await fs.writeFile(path.join(mainDir, 'README.md'), '# Repo\n', 'utf8');
  await git(mainDir, ['add', 'README.md']);
  await git(mainDir, ['commit', '-m', 'chore: init']);
  await git(mainDir, [
    'remote',
    'add',
    'origin',
    'https://github.com/Zartaroth/fivold-platform.git',
  ]);

  const service = new BacklogService({
    cwd: mainDir,
    actorOverride: OPUS_ACTOR,
    disablePush: true,
  });
  await service.init(FIVOLD_INIT_OPTIONS);
  return { mainDir, service };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const OPUS_ACTOR: ActorContext = {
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

const AGY_ACTOR: ActorContext = {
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

describe('GitHub PR inbound sync', () => {
  it('moves a merged PR in in-review to done with the system actor and warns without moving if it is in in-progress', async () => {
    const { service } = await createInitializedRepo();
    const fakeGh = new FakeGitHubPort();
    await runGithubSyncInit(service, fakeGh);

    // Ticket 1 in in-review with PR #26 merged
    await service.create({
      spec: READY_SPEC,
      title: 'PR listo para cerrar',
      type: 'feature',
      size: 'S',
      phase: 1,
      area: ['api'],
    });
    await service.move('FIV-0001', 'ready');
    await service.assign('FIV-0001', 'ctx_agy', 'sess-agy');
    await service.asActor(AGY_ACTOR).start('FIV-0001');
    await service.asActor(AGY_ACTOR).plan('FIV-0001', '- [ ] T1 Implementar PR');
    await service.asActor(AGY_ACTOR).planSubmit('FIV-0001');
    await service.asActor(AGY_ACTOR).report('FIV-0001', 'Evidencia PR #26');
    await service.asActor(AGY_ACTOR).review('FIV-0001', 26);

    // Ticket 2 in in-progress with PR #27 already merged (must warn and NOT move)
    await service.create({
      spec: READY_SPEC,
      title: 'PR merged but still in-progress',
      type: 'fix',
      phase: 1,
      area: ['api'],
    });
    await service.move('FIV-0002', 'ready');
    await service.edit('FIV-0002', { pr: 27 });
    await service.move('FIV-0002', 'planning');
    await service.plan('FIV-0002', '- [ ] T1 Arreglar endpoint');
    await service.move('FIV-0002', 'in-progress');

    fakeGh.pullRequests.set(26, {
      number: 26,
      state: 'closed',
      merged: true,
      mergedAt: '2026-12-03T18:00:00Z',
      url: 'https://github.com/Zartaroth/fivold-platform/pull/26',
    });
    fakeGh.pullRequests.set(27, {
      number: 27,
      state: 'closed',
      merged: true,
      mergedAt: '2026-12-03T18:01:00Z',
      url: 'https://github.com/Zartaroth/fivold-platform/pull/27',
    });

    const res = await runGithubSync(service, fakeGh);
    expect(res.transitionedToDone).toEqual(['FIV-0001']);
    expect(res.closedIssues).toEqual(['FIV-0001']);
    expect(res.warnings.some((w) => w.includes('FIV-0002') && w.includes('in-progress'))).toBe(
      true,
    );

    const t1 = await service.show('FIV-0001');
    expect(t1.frontmatter.status).toBe('done');
    expect(t1.frontmatter.history.at(-1)?.by).toBe('system');
    expect(t1.frontmatter.history.at(-1)?.to).toBe('done');

    const t2 = await service.show('FIV-0002');
    expect(t2.frontmatter.status).toBe('in-progress');

    const issue1 = fakeGh.issues.get(t1.frontmatter.github?.issue ?? -1);
    expect(issue1?.state).toBe('closed');
    expect(issue1?.stateReason).toBe('completed');

    expect((await service.check()).ok).toBe(true);
  });
});
