import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService } from '../../core/service.ts';
import type { ActorContext } from '../../domain/types.ts';
import type { GitHubIssue } from '../port.ts';
import { indexIssuesByTicketId } from '../sync-pr.ts';
import { runGithubSync, runGithubSyncInit } from '../sync.ts';
import { FakeGitHubPort } from './fake-github-port.ts';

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

function issue(number: number, title: string): GitHubIssue {
  return {
    number,
    nodeId: `I_${number}`,
    title,
    body: '',
    state: 'open',
    stateReason: null,
    labels: [],
    milestoneNumber: null,
  };
}

describe('Adopción de issues por prefijo configurado', () => {
  it('indexa [LW-0001] cuando el prefijo es LW y ignora el de otros prefijos', () => {
    const map = indexIssuesByTicketId(
      [issue(5, '[LW-0001] Algo'), issue(6, '[FIV-0002] Ajeno'), issue(7, 'sin id')],
      'LW',
    );
    expect([...map.keys()]).toEqual(['LW-0001']);
    expect(map.get('LW-0001')?.number).toBe(5);
  });
});

describe('Sync completo con prefijo LW', () => {
  it('adopta un issue [LW-0001] existente en lugar de crear uno nuevo', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'backlog-gh-lw-'));
    tempDirs.push(root);
    const dir = path.join(root, 'loomwork');
    await fs.mkdir(dir);
    const git = (args: string[]) => execFileAsync('git', args, { cwd: dir });
    await git(['init', '-b', 'develop']);
    await git(['config', 'user.name', 'T']);
    await git(['config', 'user.email', 't@t.local']);
    await fs.writeFile(path.join(dir, 'README.md'), '# r\n');
    await git(['add', '.']);
    await git(['commit', '-m', 'chore: init']);
    await git(['remote', 'add', 'origin', 'https://github.com/Zartaroth/loomwork.git']);

    const service = new BacklogService({ cwd: dir, actorOverride: OPUS, disablePush: true });
    await service.init({ prefix: 'LW', areas: ['core', 'github'] });
    const fake = new FakeGitHubPort();
    await runGithubSyncInit(service, fake);
    await service.create({ title: 'Previo', type: 'feature', phase: 0, area: ['github'] });
    fake.issues.set(42, { ...issue(42, '[LW-0001] Título antiguo'), body: 'Viejo' });

    const res = await runGithubSync(service, fake);
    expect(res.createdIssues).toEqual([]);
    expect(res.updatedIssues).toEqual(['LW-0001']);
    expect(fake.issues.size).toBe(1);
    expect((await service.show('LW-0001')).frontmatter.github?.issue).toBe(42);
  });
});
