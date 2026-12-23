import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService, withSyncLockOrCoalesce, type ActorContext } from '@loomwork/core';
import { FakeGitHubPort } from '../../../../github/src/test-support/fake-github-port.ts';
import { FIVOLD_INIT_OPTIONS } from '../../../../core/src/test-support/fivold.ts';
import { runCli } from '../../main.ts';
import { isolatedCliEnv } from '../../__tests__/support/isolated-env.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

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
  reason: 'integration-test',
};

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd, encoding: 'utf8' });
}

afterEach(async () => {
  process.exitCode = undefined;
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('CLI sync --init lock (LW-0036)', () => {
  it('AC2: exits non-zero with the "sync is running" message when the lock is not released', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-init-lock-cli-'));
    tempRoots.push(root);
    const mainDir = path.join(root, 'repo');
    await fs.mkdir(mainDir, { recursive: true });
    await git(mainDir, ['init', '-b', 'develop']);
    await git(mainDir, ['config', 'user.name', 'Test User']);
    await git(mainDir, ['config', 'user.email', 'test@fivold.local']);
    await fs.writeFile(path.join(mainDir, 'README.md'), '# Repo\n', 'utf8');
    await git(mainDir, ['add', 'README.md']);
    await git(mainDir, ['commit', '-m', 'chore: init']);
    await git(mainDir, ['remote', 'add', 'origin', 'https://github.com/Zartaroth/x.git']);
    const service = new BacklogService({
      cwd: mainDir,
      actorOverride: OPUS_ACTOR,
      disablePush: true,
    });
    await service.init(FIVOLD_INIT_OPTIONS);
    const fake = new FakeGitHubPort('Zartaroth', 'x');

    let release: () => void = () => undefined;
    const releaseGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered: () => void = () => undefined;
    const enteredGate = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const held = withSyncLockOrCoalesce(path.join(mainDir, '.loomwork'), async () => {
      entered();
      await releaseGate;
    });
    await enteredGate;

    const errors: string[] = [];
    const originalWrite = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string | Uint8Array) => {
      errors.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    }) as typeof process.stderr.write;
    try {
      await runCli(['node', 'loomwork', 'sync', '--init'], {
        serviceFactory: () => service,
        githubFactory: () => fake,
        env: isolatedCliEnv({ extra: { LOOMWORK_SYNC_INIT_LOCK_TIMEOUT_MS: '100' } }),
      });
    } finally {
      process.stderr.write = originalWrite;
      release();
      await held;
    }

    expect(process.exitCode).toBe(1);
    expect(errors.join('')).toMatch(/sync is running/i);
    expect(errors.join('')).toContain('.sync.lock');
    expect(fake.writeCallCount).toBe(0);
  });
});
