import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createTempBacklogRepo, OWNER_ACTOR } from '../../test-support/index.ts';
import { createBacklogSnapshot, dispatchBacklogMutation } from '../index.ts';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) {
      await fn();
    }
  }
});

async function collectBackendSourceFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') {
        continue;
      }
      files.push(...(await collectBackendSourceFiles(full)));
    } else if (entry.name.endsWith('.ts')) {
      files.push(full);
    }
  }
  return files;
}

describe('LW-0013 shared board-ui backend', () => {
  it('AC4: builds snapshot and dispatches backlog.* mutations as owner without orca references, used by both worker and web server', async () => {
    const repo = await createTempBacklogRepo();
    cleanups.push(repo.cleanup);

    const spec = [
      '### Objective',
      'Shared backend check.',
      '',
      '### Context',
      'Backend test.',
      '',
      '### Scope',
      'Shared snapshot and dispatcher.',
      '',
      '### Done when',
      '- [ ] AC1 — Works.',
    ].join('\n');

    const created = await dispatchBacklogMutation(repo.ownerService, 'backlog.create', {
      title: 'Shared backend ticket',
      type: 'feature',
      phase: 0,
      area: ['board-ui'],
      role: 'builder',
      size: 'M',
      priority: 'alta',
      deps: [],
      branch: null,
      spec,
      body: spec,
    });
    expect(created.ok).toBe(true);

    const moved = await dispatchBacklogMutation(repo.ownerService, 'backlog.move', {
      id: 'LW-0001',
      to: 'ready',
    });
    expect(moved.ok).toBe(true);

    const snapshot = await createBacklogSnapshot({
      service: repo.ownerService,
      location: {
        backlogDir: repo.backlogDir,
        mainWorktreeDir: repo.repoDir,
        source: 'workspace',
      },
      actor: OWNER_ACTOR,
    });

    expect(snapshot.status).toBe('ready');
    expect(snapshot.actor).toEqual(OWNER_ACTOR);
    expect(snapshot.tickets).toHaveLength(1);
    expect(snapshot.tickets[0]?.frontmatter.id).toBe('LW-0001');
    expect(snapshot.tickets[0]?.frontmatter.status).toBe('ready');

    const backendDir = path.resolve(import.meta.dirname, '..');
    const backendFiles = await collectBackendSourceFiles(backendDir);
    expect(backendFiles.length).toBeGreaterThan(0);
    for (const file of backendFiles) {
      const text = await fs.readFile(file, 'utf8');
      expect(text, `Found orca reference in ${file}`).not.toMatch(/orca/i);
    }

    const monorepoRoot = path.resolve(backendDir, '../../../..');
    const workerSnapshotSrc = await fs.readFile(
      path.join(monorepoRoot, 'packages/orca-plugin/src/worker/snapshot.ts'),
      'utf8',
    );
    const webApiSrc = await fs.readFile(
      path.join(monorepoRoot, 'packages/web/src/server/api.ts'),
      'utf8',
    );
    expect(workerSnapshotSrc).toContain('@loomwork/board-ui/backend');
    expect(webApiSrc).toContain('@loomwork/board-ui/backend');
  });
});
