import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService } from '../../core/service.ts';
import type { ActorContext } from '../../domain/types.ts';
import { FIVOLD_INIT_OPTIONS } from '../../test-support/fivold.ts';
import { runGithubSyncInit } from '../sync.ts';
import { FakeGitHubPort } from './fake-github-port.ts';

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

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd, encoding: 'utf8' });
}

async function createRepo(
  origin: string | null,
  name: string,
): Promise<{ service: BacklogService }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'backlog-gh-title-'));
  tempDirs.push(root);
  const mainDir = path.join(root, 'repo');
  await fs.mkdir(mainDir, { recursive: true });
  await git(mainDir, ['init', '-b', 'develop']);
  await git(mainDir, ['config', 'user.name', 'Test User']);
  await git(mainDir, ['config', 'user.email', 'test@example.local']);
  await fs.writeFile(path.join(mainDir, 'README.md'), '# Repo\n', 'utf8');
  await git(mainDir, ['add', 'README.md']);
  await git(mainDir, ['commit', '-m', 'chore: init']);
  if (origin) {
    await git(mainDir, ['remote', 'add', 'origin', origin]);
  }
  const service = new BacklogService({
    cwd: mainDir,
    actorOverride: OPUS_ACTOR,
    disablePush: true,
  });
  await service.init({ ...FIVOLD_INIT_OPTIONS, name });
  return { service };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('LW-0027 · título del Project y owner/repo desde la configuración', () => {
  it('AC1: usa github.projectTitle para crear el Project', async () => {
    const { service } = await createRepo('https://github.com/acme/widgets.git', 'loomwork');
    const config = await service.getConfig();
    await service.saveGithubConfig({ ...config.github, projectTitle: 'Acme · Board' });
    const fake = new FakeGitHubPort('acme', 'widgets');

    const result = await runGithubSyncInit(service, fake);

    expect(result.projectTitle).toBe('Acme · Board');
    expect([...fake.projects.values()].map((p) => p.title)).toEqual(['Acme · Board']);
    expect((await service.getConfig()).github.projectTitle).toBe('Acme · Board');
  });

  it('AC1: adopta un Project existente con ese título', async () => {
    const { service } = await createRepo('https://github.com/acme/widgets.git', 'loomwork');
    const config = await service.getConfig();
    await service.saveGithubConfig({ ...config.github, projectTitle: 'Acme · Board' });
    const fake = new FakeGitHubPort('acme', 'widgets');
    const existing = await fake.createUserProject('acme', 'Acme · Board', 'R_acme_widgets');

    const result = await runGithubSyncInit(service, fake);

    expect(result.createdProject).toBe(false);
    expect(result.projectId).toBe(existing.id);
    expect(fake.projects.size).toBe(1);
  });

  it('AC2: sin projectTitle el título es "<project.name> · Backlog"', async () => {
    const { service } = await createRepo('https://github.com/acme/widgets.git', 'loomwork');
    const fake = new FakeGitHubPort('acme', 'widgets');

    const result = await runGithubSyncInit(service, fake);

    expect(result.projectTitle).toBe('loomwork · Backlog');
    expect([...fake.projects.values()].map((p) => p.title)).toEqual(['loomwork · Backlog']);
  });

  it.each([['git@github.com:acme/widgets.git'], ['https://github.com/acme/widgets.git']])(
    'AC3: owner y repo salen del remote origin %s',
    async (origin) => {
      const { service } = await createRepo(origin, 'loomwork');
      const fake = new FakeGitHubPort('acme', 'widgets');

      const result = await runGithubSyncInit(service, fake);

      expect(result.owner).toBe('acme');
      expect(result.repo).toBe('widgets');
    },
  );

  it('AC3: --owner/--repo explícitos prevalecen sobre origin', async () => {
    const { service } = await createRepo('https://github.com/acme/widgets.git', 'loomwork');
    const fake = new FakeGitHubPort('other', 'thing');

    const result = await runGithubSyncInit(service, fake, { owner: 'other', repo: 'thing' });

    expect(result.owner).toBe('other');
    expect(result.repo).toBe('thing');
  });

  it('AC3: sin origin ni configuración falla en vez de usar un valor por defecto', async () => {
    const { service } = await createRepo(null, 'loomwork');

    await expect(runGithubSyncInit(service, new FakeGitHubPort())).rejects.toThrow(/origin/i);
  });

  it('AC4: una config con ids guardados sigue sincronizando con su Project', async () => {
    const { service } = await createRepo(
      'https://github.com/Zartaroth/fivold-platform.git',
      'fivold-platform',
    );
    const fake = new FakeGitHubPort();
    const legacy = await fake.createUserProject('Zartaroth', 'fivold · Backlog', 'R_fake_repo_1');
    const config = await service.getConfig();
    await service.saveGithubConfig({
      ...config.github,
      owner: 'Zartaroth',
      repo: 'fivold-platform',
      projectId: legacy.id,
      projectNumber: legacy.number,
    });

    const result = await runGithubSyncInit(service, fake);

    expect(result.createdProject).toBe(false);
    expect(result.projectId).toBe(legacy.id);
    expect(fake.projects.size).toBe(1);
  });
});
