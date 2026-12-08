import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogError } from '../../domain/errors.ts';
import type { ActorContext } from '../../domain/types.ts';
import { BacklogService } from '../service.ts';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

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

async function makeRepo(folder: string): Promise<BacklogService> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'backlog-init-'));
  tempDirs.push(root);
  const dir = path.join(root, folder);
  await fs.mkdir(dir);
  const git = (args: string[]) => execFileAsync('git', args, { cwd: dir });
  await git(['init', '-b', 'develop']);
  await git(['config', 'user.name', 'T']);
  await git(['config', 'user.email', 't@t.local']);
  await fs.writeFile(path.join(dir, 'README.md'), '# r\n');
  await git(['add', '.']);
  await git(['commit', '-m', 'chore: init']);
  return new BacklogService({ cwd: dir, actorOverride: OPUS, disablePush: true });
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

describe('init with neutral values and options', () => {
  it('without options uses the repository folder and the defaults', async () => {
    const service = await makeRepo('loomwork');
    await service.init();
    const config = await service.getConfig();
    expect(config.project).toEqual({ name: 'loomwork', ticketPrefix: 'LW', language: 'en' });
    expect(config.fields.areas).toEqual(['core', 'docs', 'repo']);
    expect(config.phases.map((p) => [p.id, p.name])).toEqual([[0, 'Backlog']]);
  });

  it('the --name, --prefix, --areas and --phases options take precedence', async () => {
    const service = await makeRepo('loomwork');
    await service.init({
      name: 'Otro',
      prefix: 'OT',
      areas: ['uno', 'dos'],
      phases: [{ id: 1, name: 'Uno', description: 'd' }],
    });
    const config = await service.getConfig();
    expect(config.project).toEqual({ name: 'Otro', ticketPrefix: 'OT', language: 'en' });
    expect(config.fields.areas).toEqual(['uno', 'dos']);
    expect(config.phases).toEqual([{ id: 1, name: 'Uno', description: 'd' }]);
  });

  it('creates with the configured prefix and rejects areas or phases outside its configuration', async () => {
    const service = await makeRepo('loomwork');
    await service.init({ prefix: 'LW', areas: ['core', 'github'] });
    const created = await service.create({ title: 'Primero', type: 'feature', area: ['github'] });
    expect(created.ticket.frontmatter.id).toBe('LW-0001');
    expect((await service.check()).ok).toBe(true);

    const badArea = service.create({ title: 'x', type: 'feature', area: ['api'] });
    await expect(badArea).rejects.toThrowError(BacklogError);
    await expect(badArea).rejects.toThrowError(/api/);
    await expect(
      service.create({ title: 'x', type: 'feature', area: ['core'], phase: 4 }),
    ).rejects.toThrowError(/phase/i);
    await expect(service.show('FIV-0001')).rejects.toThrowError(/LW/);
  });
});
