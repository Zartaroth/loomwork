import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService, type ActorContext } from '@loomwork/core';
import { FakeGitHubPort } from '../../test-support/fake-github-port.ts';
import { runGithubSyncInit } from '../index.ts';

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

async function createRepo(language: string): Promise<{ service: BacklogService }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-gh-lang-'));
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
    language,
    areas: ['core', 'github'],
    phases: [
      { id: 0, name: 'Base', description: 'Foundation' },
      { id: 1, name: 'Core', description: 'Generic core' },
    ],
  });
  return { service };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('AC4: project fields follow project.language, rename in place, and list open epics', () => {
  it('creates Spanish field names and Sin fase / Sin épica when language is es', async () => {
    const { service } = await createRepo('es');
    const fakeGh = new FakeGitHubPort('Zartaroth', 'loomwork');

    await service.createEpic({ title: 'Espejo GitHub', phase: 1 });
    const closedEpic = await service.createEpic({ title: 'Cerrada', phase: 0 });
    await service.closeEpic(closedEpic.epic.frontmatter.id);

    const res = await runGithubSyncInit(service, fakeGh);
    expect(res.createdFields).toEqual([
      'Estado',
      'Fase',
      'Rol',
      'Tamaño',
      'Prioridad',
      'Áreas',
      'Épica',
    ]);
    expect(res.createdMilestones).toEqual(['Fase 0 · Base', 'Fase 1 · Core']);

    const project = [...fakeGh.projects.values()][0];
    const phaseField = project?.fields.find((f) => f.name === 'Fase');
    expect(
      phaseField?.dataType === 'SINGLE_SELECT' ? phaseField.options.map((o) => o.name) : [],
    ).toEqual(['Fase 0 · Base', 'Fase 1 · Core', 'Sin fase']);

    const epicField = project?.fields.find((f) => f.name === 'Épica');
    expect(
      epicField?.dataType === 'SINGLE_SELECT' ? epicField.options.map((o) => o.name) : [],
    ).toEqual(['Sin épica', 'EPIC-01 · Espejo GitHub']);

    const cfg = await service.getConfig();
    expect(Object.keys(cfg.github.fieldIds)).toEqual([
      'state',
      'phase',
      'role',
      'size',
      'priority',
      'areas',
      'epic',
    ]);
  });

  it('creates English field names, renames recorded fields/labels/milestones in place without duplicating', async () => {
    const { service } = await createRepo('en');
    const fakeGh = new FakeGitHubPort('Zartaroth', 'loomwork');

    const project = await fakeGh.createUserProject(
      'Zartaroth',
      'loomwork · Backlog',
      'R_Zartaroth_loomwork',
    );
    const oldState = await fakeGh.createProjectField({
      projectId: project.id,
      name: 'Estado',
      dataType: 'SINGLE_SELECT',
      options: [{ name: 'Backlog', color: 'GRAY', description: 'Backlog' }],
    });
    const oldRole = await fakeGh.createProjectField({
      projectId: project.id,
      name: 'Agente',
      dataType: 'SINGLE_SELECT',
      options: [{ name: 'builder', color: 'BLUE', description: 'Role builder' }],
    });
    const oldAreas = await fakeGh.createProjectField({
      projectId: project.id,
      name: 'Áreas',
      dataType: 'TEXT',
    });

    await fakeGh.createLabel('Zartaroth', 'loomwork', {
      name: 'tipo:feature',
      color: '0e8a16',
      description: 'Old label',
    });
    const oldMilestone = await fakeGh.createMilestone('Zartaroth', 'loomwork', {
      title: 'Fase 0 · Base',
      description: 'Old desc',
    });

    const cfg = await service.getConfig();
    await service.saveGithubConfig({
      ...cfg.github,
      owner: 'Zartaroth',
      repo: 'loomwork',
      projectId: project.id,
      projectNumber: project.number,
      fieldIds: {
        state: oldState.id,
        role: oldRole.id,
        areas: oldAreas.id,
      },
    });

    await service.createEpic({ title: 'Open Epic', phase: 1 });

    const res = await runGithubSyncInit(service, fakeGh);
    expect(res.updatedFields).toEqual(expect.arrayContaining(['State', 'Role', 'Areas']));
    expect(res.createdFields).toEqual(['Phase', 'Size', 'Priority', 'Epic']);

    const details = await fakeGh.getProjectDetails(project.id);
    expect(details.fields).toHaveLength(7);
    expect(details.fields.find((f) => f.id === oldState.id)?.name).toBe('State');
    expect(details.fields.find((f) => f.id === oldRole.id)?.name).toBe('Role');
    expect(details.fields.find((f) => f.id === oldAreas.id)?.name).toBe('Areas');

    const nextCfg = await service.getConfig();
    expect(nextCfg.github.fieldIds.state).toBe(oldState.id);
    expect(nextCfg.github.fieldIds.role).toBe(oldRole.id);
    expect(nextCfg.github.fieldIds.areas).toBe(oldAreas.id);

    const labels = await fakeGh.listLabels('Zartaroth', 'loomwork');
    expect(labels.some((l) => l.name === 'type:feature')).toBe(true);
    expect(labels.some((l) => l.name === 'tipo:feature')).toBe(false);

    const milestones = await fakeGh.listMilestones('Zartaroth', 'loomwork');
    const renamedMilestone = milestones.find((m) => m.number === oldMilestone.number);
    expect(renamedMilestone?.title).toBe('Phase 0 · Base');
    expect(milestones).toHaveLength(2);
  });
});
