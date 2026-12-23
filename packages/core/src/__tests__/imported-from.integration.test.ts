import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BacklogService,
  createSystemActorContext,
  type ActorContext,
  type TicketId,
} from '../index.ts';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

const ORCHESTRATOR: ActorContext = {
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

const IMPORTED = { issue: 42, url: 'https://github.com/acme/app/issues/42' };

async function makeService(): Promise<BacklogService> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-imported-from-'));
  tempDirs.push(root);
  const git = (args: string[]) => execFileAsync('git', args, { cwd: root });
  await git(['init', '-b', 'develop']);
  await git(['config', 'user.name', 'T']);
  await git(['config', 'user.email', 't@t.local']);
  await fs.writeFile(path.join(root, 'README.md'), '# r\n');
  await git(['add', '.']);
  await git(['commit', '-m', 'chore: init']);
  const service = new BacklogService({
    cwd: root,
    actorOverride: ORCHESTRATOR,
    disablePush: true,
  });
  await service.init({ prefix: 'LW' });
  return service;
}

async function proposeImport(service: BacklogService): Promise<TicketId> {
  const parent = await service.create({ title: 'First', type: 'docs', phase: 0 });
  const proposed = await service.propose({
    parent: parent.ticket.frontmatter.id,
    type: 'feature',
    title: 'Original issue title',
    spec: 'Imported from GitHub',
    importedFrom: IMPORTED,
  });
  return proposed.ticket.frontmatter.id;
}

describe('AC4: importedFrom on proposals', () => {
  it('AC4: a proposal keeps importedFrom and leaves github null', async () => {
    const service = await makeService();
    const id = await proposeImport(service);
    const ticket = await service.show(id);
    expect(ticket.frontmatter.status).toBe('proposed');
    expect(ticket.frontmatter.importedFrom).toEqual(IMPORTED);
    expect(ticket.frontmatter.github).toBeNull();
  });

  it('AC4: approving copies the issue number into github', async () => {
    const service = await makeService();
    const id = await proposeImport(service);
    await service.approve(id);
    const ticket = await service.show(id);
    expect(ticket.frontmatter.status).toBe('backlog');
    expect(ticket.frontmatter.github).toEqual({ issue: 42, item: null });
    expect(ticket.frontmatter.importedFrom).toEqual(IMPORTED);
  });

  it('AC4: rejecting leaves github null so the original issue is never touched', async () => {
    const service = await makeService();
    const id = await proposeImport(service);
    await service.reject(id, 'not now');
    const ticket = await service.show(id);
    expect(ticket.frontmatter.status).toBe('discarded');
    expect(ticket.frontmatter.github).toBeNull();
  });

  it('AC4: approving does not replace a github reference that already exists', async () => {
    const service = await makeService();
    const id = await proposeImport(service);
    await service
      .asActor(createSystemActorContext())
      .saveTicketGithubRefs([{ id, github: { issue: 7, item: null } }]);
    await service.approve(id);
    expect((await service.show(id)).frontmatter.github?.issue).toBe(7);
  });
});
