import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService, type ActorContext } from '@loomwork/core';
import { READY_SPEC } from '../../../../core/src/test-support/ready-spec.ts';
import type { GitHubPort } from '../../port/index.ts';
import { FakeGitHubPort } from '../../test-support/fake-github-port.ts';
import { runGithubSync, runGithubSyncInit } from '../index.ts';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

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

async function createRepo(): Promise<{ service: BacklogService }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-gh-epics-'));
  tempDirs.push(root);
  const dir = path.join(root, 'repo');
  await fs.mkdir(dir, { recursive: true });
  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.name', 'Test User'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: dir });
  await fs.writeFile(path.join(dir, 'README.md'), '# Repo\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: dir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: dir });
  await execFileAsync(
    'git',
    ['remote', 'add', 'origin', 'https://github.com/Zartaroth/loomwork.git'],
    {
      cwd: dir,
    },
  );

  const service = new BacklogService({
    cwd: dir,
    actorOverride: OPUS_ACTOR,
    disablePush: true,
  });
  await service.init({
    name: 'loomwork',
    prefix: 'LW',
    language: 'en',
    areas: ['core', 'github'],
    phases: [
      { id: 0, name: 'Base', description: 'Foundation' },
      { id: 2, name: 'Views', description: 'GitHub mirror' },
    ],
  });
  return { service };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('AC3: epics as parent issues and tickets as sub-issues', () => {
  it('creates epic parent issues in sync init and sync, links ticket sub-issues, and stores github.issue without adding epics to the Project', async () => {
    const { service } = await createRepo();
    const fakeGh = new FakeGitHubPort('Zartaroth', 'loomwork');

    await service.createEpic({
      title: 'GitHub Mirror',
      phase: 2,
      sdd: 'docs/sdd/05-integrations.md#51-github-projects-loomworkgithub',
      body: 'Mirror epics and tickets.',
    });

    const initRes = await runGithubSyncInit(service, fakeGh);
    expect(initRes.createdLabels).toContain('type:epic');

    const epicAfterInit = await service.showEpic('EPIC-01');
    const epicIssueNumber = (
      epicAfterInit.epic.frontmatter as { github?: { issue: number } | null }
    ).github?.issue;
    expect(epicIssueNumber).toBeTypeOf('number');
    const epicIssue = fakeGh.issues.get(epicIssueNumber!);
    expect(epicIssue?.title).toBe('[EPIC-01] GitHub Mirror');
    expect(epicIssue?.labels).toEqual(['type:epic']);
    expect(epicIssue?.body).toContain('Mirror epics and tickets.');

    const project = [...fakeGh.projects.values()][0];
    expect(project?.items.some((item) => item.issueNumber === epicIssueNumber)).toBe(false);

    await service.create({
      spec: READY_SPEC,
      title: 'Extract github package',
      type: 'feature',
      epic: 'EPIC-01',
      phase: 2,
      area: ['github'],
    });

    await runGithubSync(service, fakeGh);
    const ticket = await service.show('LW-0001');
    const ticketIssueNumber = ticket.frontmatter.github?.issue;
    expect(ticketIssueNumber).toBeTypeOf('number');

    const subIssueList = await (
      fakeGh as GitHubPort & {
        listSubIssues(
          owner: string,
          repo: string,
          parentIssueNumber: number,
        ): Promise<Array<{ number: number }>>;
      }
    ).listSubIssues('Zartaroth', 'loomwork', epicIssueNumber!);
    expect(subIssueList.map((s) => s.number)).toEqual([ticketIssueNumber]);

    const item = project?.items.find((i) => i.issueNumber === ticketIssueNumber);
    const epicFieldVal = item?.fieldValues.find((fv) => fv.fieldName === 'Epic');
    expect(epicFieldVal?.kind === 'single_select' ? epicFieldVal.name : null).toBe(
      'EPIC-01 · GitHub Mirror',
    );

    fakeGh.resetWriteCount();
    const second = await runGithubSync(service, fakeGh);
    expect(second.commitSha).toBeNull();
    expect(fakeGh.writeCallCount).toBe(0);
  });

  it('moves the sub-issue link when a ticket changes epic and detaches it when epic is cleared', async () => {
    const { service } = await createRepo();
    const fakeGh = new FakeGitHubPort('Zartaroth', 'loomwork');

    await service.createEpic({ title: 'Epic One', phase: 2 });
    await service.createEpic({ title: 'Epic Two', phase: 2 });
    await runGithubSyncInit(service, fakeGh);

    await service.create({
      spec: READY_SPEC,
      title: 'Movable ticket',
      type: 'feature',
      epic: 'EPIC-01',
      phase: 2,
      area: ['github'],
    });
    await runGithubSync(service, fakeGh);

    const e1Issue = (
      (await service.showEpic('EPIC-01')).epic.frontmatter as { github?: { issue: number } }
    ).github!.issue;
    const e2Issue = (
      (await service.showEpic('EPIC-02')).epic.frontmatter as { github?: { issue: number } }
    ).github!.issue;
    const ticketIssue = (await service.show('LW-0001')).frontmatter.github!.issue;

    await service.edit('LW-0001', { epic: 'EPIC-02' });
    await runGithubSync(service, fakeGh);

    const portWithSubs = fakeGh as GitHubPort & {
      listSubIssues(
        owner: string,
        repo: string,
        parentIssueNumber: number,
      ): Promise<Array<{ number: number }>>;
    };
    expect(
      (await portWithSubs.listSubIssues('Zartaroth', 'loomwork', e1Issue)).map((s) => s.number),
    ).toEqual([]);
    expect(
      (await portWithSubs.listSubIssues('Zartaroth', 'loomwork', e2Issue)).map((s) => s.number),
    ).toEqual([ticketIssue]);

    await service.edit('LW-0001', { epic: null });
    await runGithubSync(service, fakeGh);
    expect(
      (await portWithSubs.listSubIssues('Zartaroth', 'loomwork', e2Issue)).map((s) => s.number),
    ).toEqual([]);
  });

  it('closes epic issue on close and discard, reopens on reopen, and adopts existing [EPIC-ID] issues', async () => {
    const { service } = await createRepo();
    const fakeGh = new FakeGitHubPort('Zartaroth', 'loomwork');

    await service.createEpic({ title: 'Adopted Epic', phase: 0 });
    fakeGh.issues.set(77, {
      number: 77,
      nodeId: 'I_existing_epic_77',
      title: '[EPIC-01] Legacy title',
      body: 'Old body',
      state: 'open',
      stateReason: null,
      labels: [],
      milestoneNumber: null,
    });

    await runGithubSyncInit(service, fakeGh);
    await runGithubSync(service, fakeGh);

    expect(fakeGh.issues.size).toBe(1);
    const adopted = await service.showEpic('EPIC-01');
    expect((adopted.epic.frontmatter as { github?: { issue: number } }).github).toEqual({
      issue: 77,
    });
    expect(fakeGh.issues.get(77)?.title).toBe('[EPIC-01] Adopted Epic');
    expect(fakeGh.issues.get(77)?.labels).toEqual(['type:epic']);

    await service.closeEpic('EPIC-01');
    await runGithubSync(service, fakeGh);
    expect(fakeGh.issues.get(77)?.state).toBe('closed');
    expect(fakeGh.issues.get(77)?.stateReason).toBe('completed');

    await service.reopenEpic('EPIC-01', 'More scope');
    await runGithubSync(service, fakeGh);
    expect(fakeGh.issues.get(77)?.state).toBe('open');
    expect(fakeGh.issues.get(77)?.stateReason).toBe('reopened');

    await service.discardEpic('EPIC-01', 'Dropped');
    await runGithubSync(service, fakeGh);
    expect(fakeGh.issues.get(77)?.state).toBe('closed');
    expect(fakeGh.issues.get(77)?.stateReason).toBe('not_planned');
  });
});
