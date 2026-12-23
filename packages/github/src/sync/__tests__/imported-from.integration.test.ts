import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService, type ActorContext } from '@loomwork/core';
import { FakeGitHubPort } from '../../test-support/fake-github-port.ts';
import { runGithubSync, runGithubSyncInit } from '../index.ts';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

const OPUS: ActorContext = {
  role: 'orchestrator',
  tier: null,
  actor: 'orchestrator',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: 's',
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'test',
};

async function setup(): Promise<{ service: BacklogService; fake: FakeGitHubPort }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-imported-sync-'));
  tempDirs.push(root);
  const git = (args: string[]) => execFileAsync('git', args, { cwd: root });
  await git(['init', '-b', 'develop']);
  await git(['config', 'user.name', 'T']);
  await git(['config', 'user.email', 't@t.local']);
  await fs.writeFile(path.join(root, 'README.md'), '# r\n');
  await git(['add', '.']);
  await git(['commit', '-m', 'chore: init']);
  await git(['remote', 'add', 'origin', 'https://github.com/Zartaroth/loomwork.git']);
  const service = new BacklogService({ cwd: root, actorOverride: OPUS, disablePush: true });
  await service.init({ prefix: 'LW', areas: ['core', 'github'] });
  const fake = new FakeGitHubPort();
  await runGithubSyncInit(service, fake);
  fake.issues.set(42, {
    number: 42,
    nodeId: 'I_42',
    title: 'Original title',
    body: 'Original body',
    state: 'open',
    stateReason: null,
    labels: [],
    milestoneNumber: null,
  });
  return { service, fake };
}

describe('AC4: an imported issue is only adopted once approved', () => {
  it('AC4: a pass over a rejected import makes no call on the original issue', async () => {
    const { service, fake } = await setup();
    const parent = await service.create({ title: 'First', type: 'docs', phase: 0 });
    const proposed = await service.propose({
      parent: parent.ticket.frontmatter.id,
      type: 'feature',
      title: 'Original title',
      importedFrom: { issue: 42, url: 'https://github.com/acme/app/issues/42' },
    });
    await service.reject(proposed.ticket.frontmatter.id, 'not now');
    await runGithubSync(service, fake);
    const original = fake.issues.get(42);
    expect(original?.title).toBe('Original title');
    expect(original?.state).toBe('open');
    expect(original?.body).toBe('Original body');
    // The sync may give the discarded ticket its own closed issue, never the original one.
    const rejected = await service.show(proposed.ticket.frontmatter.id);
    expect(rejected.frontmatter.github?.issue).not.toBe(42);
  });

  it('AC4: after approval the sync adopts the issue and prefixes its title with the id', async () => {
    const { service, fake } = await setup();
    const parent = await service.create({ title: 'First', type: 'docs', phase: 0 });
    const proposed = await service.propose({
      parent: parent.ticket.frontmatter.id,
      type: 'feature',
      title: 'Original title',
      importedFrom: { issue: 42, url: 'https://github.com/acme/app/issues/42' },
    });
    const id = proposed.ticket.frontmatter.id;
    await service.approve(id);
    await runGithubSync(service, fake);
    expect(fake.issues.get(42)?.title).toContain(`[${id}]`);
    expect((await service.show(id)).frontmatter.github?.issue).toBe(42);
  });
});
