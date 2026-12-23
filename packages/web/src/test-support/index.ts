import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { BacklogService, type ActorContext } from '@loomwork/core';

const execFileAsync = promisify(execFile);

export const TEST_OWNER_ACTOR: ActorContext = {
  role: 'owner',
  tier: null,
  actor: 'owner',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'Web test owner fixture',
};

export function createValidSpec(summary = 'Implement web board feature.'): string {
  return [
    '### Objective',
    summary,
    '',
    '### Context',
    'Localhost web board integration test.',
    '',
    '### Scope',
    'Temporary test repository.',
    '',
    '### Done when',
    '- [ ] AC1 — Works end to end.',
  ].join('\n');
}

export async function createTempBacklogRepo(): Promise<{
  repoDir: string;
  backlogDir: string;
  ownerService: BacklogService;
  cleanup: () => Promise<void>;
}> {
  const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'loomwork-web-test-'));

  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: repoDir });
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Test Repo\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: repoDir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir });

  const ownerService = new BacklogService({
    cwd: repoDir,
    disablePush: true,
    actorOverride: TEST_OWNER_ACTOR,
  });

  const initRes = await ownerService.init({
    name: 'loomwork-web-test',
    prefix: 'LW',
    areas: ['web', 'core'],
    phases: [
      { id: 0, name: 'Base', description: 'Base phase.' },
      { id: 1, name: 'Board', description: 'Board phase.' },
    ],
  });

  return {
    repoDir,
    backlogDir: initRes.backlogDir,
    ownerService,
    cleanup: () => fs.rm(repoDir, { recursive: true, force: true }),
  };
}
