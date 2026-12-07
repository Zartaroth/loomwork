import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogError } from '../../domain/errors.ts';
import type { ActorContext } from '../../domain/types.ts';
import { FIVOLD_INIT_OPTIONS } from '../../test-support/fivold.ts';
import { BacklogService } from '../service.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const OPUS: ActorContext = {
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

const WORKER: ActorContext = {
  role: 'worker',
  tier: 'builder',
  actor: 'worker:builder',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: 'sess-worker',
  dispatchId: 'ctx_worker',
  terminalHandle: null,
  orcaAgent: null,
  reason: 'test',
};

async function createRepo(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-config-core-'));
  tempRoots.push(dir);
  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: dir });
  await fs.writeFile(path.join(dir, 'README.md'), '# Repo\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: dir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: dir });
  await new BacklogService({ cwd: dir, actorOverride: OPUS, disablePush: true }).init(
    FIVOLD_INIT_OPTIONS,
  );
  return dir;
}

describe('AC6: BacklogService configGet and configSet', () => {
  it('AC6: configSet writes valid dotted keys in one commit, rejects invalid values untouched, and refuses workers', async () => {
    const repoDir = await createRepo();
    const backlogDir = path.join(repoDir, '.loomwork');
    const configPath = path.join(backlogDir, 'loomwork.yaml');

    const opusSvc = new BacklogService({ cwd: repoDir, actorOverride: OPUS, disablePush: true });
    const workerSvc = new BacklogService({
      cwd: repoDir,
      actorOverride: WORKER,
      disablePush: true,
    });

    const beforeCommits = Number(
      (
        await execFileAsync('git', ['rev-list', '--count', 'HEAD'], { cwd: backlogDir })
      ).stdout.trim(),
    );

    const setRes = await opusSvc.configSet('tdd.checks.api', ['pnpm lint', 'pnpm typecheck']);
    expect(setRes.commitSha).toBeTruthy();
    expect(setRes.config.tdd?.checks?.api).toEqual(['pnpm lint', 'pnpm typecheck']);

    const afterCommits = Number(
      (
        await execFileAsync('git', ['rev-list', '--count', 'HEAD'], { cwd: backlogDir })
      ).stdout.trim(),
    );
    expect(afterCommits).toBe(beforeCommits + 1);

    const getRes = await workerSvc.configGet('tdd.checks.api');
    expect(getRes.value).toEqual(['pnpm lint', 'pnpm typecheck']);

    const yamlBeforeInvalid = await fs.readFile(configPath, 'utf8');
    await expect(opusSvc.configSet('wip.maxActive', -1)).rejects.toThrowError(BacklogError);
    expect(await fs.readFile(configPath, 'utf8')).toBe(yamlBeforeInvalid);

    let workerErr: BacklogError | undefined;
    try {
      await workerSvc.configSet('wip.maxActive', 10);
    } catch (err) {
      if (err instanceof BacklogError) {
        workerErr = err;
      }
    }
    expect(workerErr?.code).toBe('PERMISSION_DENIED');
    expect(await fs.readFile(configPath, 'utf8')).toBe(yamlBeforeInvalid);
  });
});
