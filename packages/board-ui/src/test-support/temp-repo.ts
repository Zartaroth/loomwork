import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { BacklogService } from '@loomwork/core';
import { OWNER_ACTOR } from './fixtures.ts';

const execFileAsync = promisify(execFile);

export async function createTempBacklogRepo(): Promise<{
  repoDir: string;
  backlogDir: string;
  ownerService: BacklogService;
  cleanup: () => Promise<void>;
}> {
  const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'loomwork-board-ui-backend-'));

  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: repoDir });
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Test\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: repoDir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir });

  const ownerService = new BacklogService({
    cwd: repoDir,
    disablePush: true,
    actorOverride: OWNER_ACTOR,
  });

  const initRes = await ownerService.init({
    name: 'loomwork-backend-test',
    prefix: 'LW',
    areas: ['board-ui', 'core'],
    phases: [{ id: 0, name: 'Base', description: 'Base phase.' }],
  });

  return {
    repoDir,
    backlogDir: initRes.backlogDir,
    ownerService,
    cleanup: () => fs.rm(repoDir, { recursive: true, force: true }),
  };
}
