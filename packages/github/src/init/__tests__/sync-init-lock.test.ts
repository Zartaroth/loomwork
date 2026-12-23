import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BacklogService,
  SyncLockTimeoutError,
  withSyncLockOrCoalesce,
  type ActorContext,
} from '@loomwork/core';
import { FIVOLD_INIT_OPTIONS } from '../../../../core/src/test-support/fivold.ts';
import { FakeGitHubPort } from '../../test-support/fake-github-port.ts';
import { runGithubSync, runGithubSyncInit } from '../../sync/index.ts';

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

async function createInitializedRepo(): Promise<{ lockDir: string; service: BacklogService }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'backlog-init-lock-'));
  tempDirs.push(root);
  const mainDir = path.join(root, 'repo');
  await fs.mkdir(mainDir, { recursive: true });
  await git(mainDir, ['init', '-b', 'develop']);
  await git(mainDir, ['config', 'user.name', 'Test User']);
  await git(mainDir, ['config', 'user.email', 'test@fivold.local']);
  await fs.writeFile(path.join(mainDir, 'README.md'), '# Repo\n', 'utf8');
  await git(mainDir, ['add', 'README.md']);
  await git(mainDir, ['commit', '-m', 'chore: init']);
  await git(mainDir, [
    'remote',
    'add',
    'origin',
    'https://github.com/Zartaroth/fivold-platform.git',
  ]);
  const service = new BacklogService({
    cwd: mainDir,
    actorOverride: OPUS_ACTOR,
    disablePush: true,
  });
  await service.init(FIVOLD_INIT_OPTIONS);
  return { lockDir: path.join(mainDir, '.loomwork'), service };
}

function gate(): { promise: Promise<void>; open: () => void } {
  let open: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

/** Holds `.sync.lock` through the production helper until the gate opens. */
function holdLock(lockDir: string): { release: () => void; held: Promise<unknown> } {
  const release = gate();
  const entered = gate();
  const held = withSyncLockOrCoalesce(lockDir, async () => {
    entered.open();
    await release.promise;
  });
  return { release: release.open, held: entered.promise.then(() => held) };
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('sync --init takes the sync lock (LW-0036)', () => {
  it('AC1: init makes no GitHub write while another holder owns .sync.lock, then completes', async () => {
    const { lockDir, service } = await createInitializedRepo();
    const fake = new FakeGitHubPort();
    const holder = holdLock(lockDir);
    await pause(20);

    const initPromise = runGithubSyncInit(service, fake, {
      initLockOptions: { timeoutMs: 5_000, retryDelayMs: 10 },
    });
    await pause(150);
    expect(fake.writeCallCount).toBe(0);

    holder.release();
    const result = await initPromise;
    await holder.held;

    expect(result.dryRun).toBe(false);
    expect(fake.writeCallCount).toBeGreaterThan(0);
    expect(existsSync(path.join(lockDir, '.sync.lock'))).toBe(false);
  });

  it('AC2: init throws the typed error and writes nothing when the lock is not released in time', async () => {
    const { lockDir, service } = await createInitializedRepo();
    const fake = new FakeGitHubPort();
    const holder = holdLock(lockDir);
    await pause(20);

    await expect(
      runGithubSyncInit(service, fake, { initLockOptions: { timeoutMs: 100, retryDelayMs: 10 } }),
    ).rejects.toBeInstanceOf(SyncLockTimeoutError);
    expect(fake.writeCallCount).toBe(0);

    holder.release();
    await holder.held;
  });

  it('AC3: a sync during init coalesces and init runs exactly one sync pass before releasing', async () => {
    const { lockDir, service } = await createInitializedRepo();
    const fake = new FakeGitHubPort();
    await runGithubSyncInit(service, fake);
    await service.create({ title: 'Pending ticket', type: 'feature', phase: 0, area: ['tools'] });
    fake.resetWriteCount();

    const entered = gate();
    const release = gate();
    const originalListLabels = fake.listLabels.bind(fake);
    fake.listLabels = async (...args) => {
      entered.open();
      await release.promise;
      return originalListLabels(...args);
    };

    const initPromise = runGithubSyncInit(service, fake);
    await entered.promise;
    const coalesced = await runGithubSync(service, fake);

    expect(coalesced.coalesced).toBe(true);
    expect(fake.issues.size).toBe(0);
    expect(existsSync(path.join(lockDir, '.sync-requested'))).toBe(true);

    release.open();
    await initPromise;

    expect(fake.issues.size).toBe(1);
    expect(existsSync(path.join(lockDir, '.sync-requested'))).toBe(false);
    expect(existsSync(path.join(lockDir, '.sync.lock'))).toBe(false);
  });

  it('AC4: --dry-run never creates .sync.lock', async () => {
    const { lockDir, service } = await createInitializedRepo();
    const fake = new FakeGitHubPort();
    let lockSeen = false;
    const originalListLabels = fake.listLabels.bind(fake);
    fake.listLabels = async (...args) => {
      lockSeen ||= existsSync(path.join(lockDir, '.sync.lock'));
      return originalListLabels(...args);
    };

    await runGithubSyncInit(service, fake, { dryRun: true });

    expect(lockSeen).toBe(false);
    expect(existsSync(path.join(lockDir, '.sync.lock'))).toBe(false);
  });

  it('AC4: a stale lock older than the expiry is removed and init proceeds', async () => {
    const { lockDir, service } = await createInitializedRepo();
    const fake = new FakeGitHubPort();
    await fs.writeFile(
      path.join(lockDir, '.sync.lock'),
      JSON.stringify({
        token: 'dead',
        pid: 1,
        owner: 'sync',
        acquiredAt: new Date(0).toISOString(),
        expiresAt: Date.now() - 1_000,
      }),
      'utf8',
    );

    const result = await runGithubSyncInit(service, fake, {
      initLockOptions: { timeoutMs: 2_000, retryDelayMs: 10 },
    });

    expect(result.dryRun).toBe(false);
    expect(fake.writeCallCount).toBeGreaterThan(0);
    expect(existsSync(path.join(lockDir, '.sync.lock'))).toBe(false);
  });
});
