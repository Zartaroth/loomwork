import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BacklogError,
  BacklogService,
  readBacklogConfig,
  writeBacklogConfig,
  type ActorContext,
  type TicketId,
} from '../../../index.ts';
import { READY_SPEC } from '../../../test-support/ready-spec.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

function makeActor(role: ActorContext['role'], name: ActorContext['actor']): ActorContext {
  return {
    role,
    tier: null,
    actor: name,
    ownedTicketId: null,
    rule: 'override',
    worktree: null,
    sessionId: null,
    dispatchId: null,
    terminalHandle: null,
    orcaAgent: null,
    reason: 'test',
  };
}

const ORCH = makeActor('orchestrator', 'orchestrator');
const WORKER = makeActor('worker', 'worker:builder');

async function expectBacklogError(promise: Promise<unknown>): Promise<BacklogError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(BacklogError);
    return error as BacklogError;
  }
  throw new Error('Expected a BacklogError');
}

async function setupRepo(): Promise<{
  repoDir: string;
  backlogDir: string;
  orch: BacklogService;
  worker: BacklogService;
}> {
  const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-tdd-contract-'));
  tempRoots.push(repoDir);
  await git(repoDir, ['init', '-b', 'develop']);
  await git(repoDir, ['config', 'user.name', 'Test User']);
  await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Test\n', 'utf8');
  await git(repoDir, ['add', 'README.md']);
  await git(repoDir, ['commit', '-m', 'chore: init']);

  const orch = new BacklogService({ cwd: repoDir, actorOverride: ORCH, disablePush: true });
  await orch.init({ name: 'tdd-test', prefix: 'LW', areas: ['core'] });
  const backlogDir = path.join(repoDir, '.loomwork');
  const config = await readBacklogConfig(backlogDir);
  config.tdd = {
    baseBranch: 'develop',
    relatedCommand: 'node -e "process.exit(0)"',
    testCommand: 'node -e "process.exit(0)"',
  };
  await writeBacklogConfig(backlogDir, config);
  await git(backlogDir, ['add', 'loomwork.yaml']);
  await git(backlogDir, ['commit', '-m', 'chore: configure noop test runner']);
  const worker = new BacklogService({
    cwd: repoDir,
    actorOverride: { ...WORKER, worktree: repoDir },
    disablePush: true,
  });
  return { repoDir, backlogDir, orch, worker };
}

async function prepareInProgressTicket(
  repoDir: string,
  orch: BacklogService,
  worker: BacklogService,
  opts: { type: 'feature' | 'fix' | 'bug' | 'chore'; size: 'S' | 'M' | 'L'; title: string },
): Promise<{ id: TicketId; workerForTicket: BacklogService }> {
  const spec =
    opts.type === 'bug'
      ? `${READY_SPEC}\n- [ ] AC2 — Regression test reproduces the bug.`
      : READY_SPEC;
  const { ticket } = await orch.create({
    title: opts.title,
    type: opts.type,
    size: opts.size,
    area: ['core'],
    spec,
  });
  const id = ticket.frontmatter.id;
  await orch.move(id, 'ready');
  await orch.assign(id, `ctx_${id}`, `sess_${id}`, repoDir);
  const ownedWorker = worker.asActor({
    ...WORKER,
    ownedTicketId: id,
    dispatchId: `ctx_${id}`,
    sessionId: `sess_${id}`,
  });
  await ownedWorker.start(id);
  await ownedWorker.plan(id, '- [ ] T1 implement\n');
  await ownedWorker.planSubmit(id);
  if (opts.size === 'L') {
    await orch.planApprove(id);
  }
  await ownedWorker.report(id, 'Initial report notes.');
  return { id, workerForTicket: ownedWorker };
}

async function commitFile(
  repoDir: string,
  relPath: string,
  content: string,
  message: string,
): Promise<string> {
  const fullPath = path.join(repoDir, relPath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, content, 'utf8');
  await git(repoDir, ['add', relPath]);
  await git(repoDir, ['commit', '-m', message]);
  return git(repoDir, ['rev-parse', 'HEAD']);
}

describe('test contract integration (AC1, AC3, AC4, rebase, check)', () => {
  it('AC1: red records the commit and its contract test files, and refuses commits without test files or when already recorded', async () => {
    const { repoDir, orch, worker } = await setupRepo();
    const { id, workerForTicket } = await prepareInProgressTicket(repoDir, orch, worker, {
      type: 'feature',
      size: 'M',
      title: 'Feature with red commit',
    });

    await commitFile(repoDir, 'src/impl.ts', 'export const x = 1;\n', 'feat: impl only');
    const noTestErr = await expectBacklogError(workerForTicket.red(id));
    expect(noTestErr.code).toBe('VALIDATION_ERROR');
    expect(noTestErr.message).toMatch(/test/i);

    const redSha = await commitFile(
      repoDir,
      'src/__tests__/impl.test.ts',
      "import { expect, it } from 'vitest';\nit('AC1', () => {\n  expect(1).toBe(1);\n});\n",
      'test(core): red — LW-0001',
    );
    const res = await workerForTicket.red(id);
    expect(res.ticket.frontmatter.tdd).toEqual({
      red: {
        sha: redSha,
        by: 'worker:builder',
        dispatch: `ctx_${id}`,
      },
      tests: ['src/__tests__/impl.test.ts'],
    });

    await commitFile(
      repoDir,
      'src/__tests__/other.test.ts',
      "import { expect, it } from 'vitest';\nit('extra', () => {\n  expect(2).toBe(2);\n});\n",
      'test(core): second test commit',
    );
    const alreadyErr = await expectBacklogError(workerForTicket.red(id));
    expect(alreadyErr.code).toBe('VALIDATION_ERROR');
    expect(alreadyErr.message).toMatch(/unlock-test/i);
  });

  it('AC3: unlock-test is refused for a worker, accepted for the orchestrator, logged, and verify reports the unlocked file', async () => {
    const { repoDir, orch, worker } = await setupRepo();
    const { id, workerForTicket } = await prepareInProgressTicket(repoDir, orch, worker, {
      type: 'feature',
      size: 'M',
      title: 'Unlock test flow',
    });

    await commitFile(
      repoDir,
      'src/feature.test.ts',
      "it('AC1', () => {\n  expect(1).toBe(1);\n});\n",
      'test: red',
    );
    await workerForTicket.red(id);

    await commitFile(
      repoDir,
      'src/feature.test.ts',
      "it.skip('AC1', () => {\n  expect(1).toBe(1);\n});\n",
      'test: weakened',
    );

    const failedVerify = await workerForTicket.verify(id);
    expect(failedVerify.ok).toBe(false);
    expect(failedVerify.ticket.frontmatter.tdd?.verified?.ok).toBe(false);
    expect(failedVerify.ticket.sections.report).toContain('Test contract');

    const workerUnlockErr = await expectBacklogError(
      workerForTicket.unlockTest(id, {
        file: 'src/feature.test.ts',
        reason: 'Spec adjusted',
      }),
    );
    expect(workerUnlockErr.code).toBe('PERMISSION_DENIED');

    const unlocked = await orch.unlockTest(id, {
      file: 'src/feature.test.ts',
      reason: 'Spec adjusted',
    });
    expect(unlocked.ticket.sections.log).toContain('src/feature.test.ts');
    expect(unlocked.ticket.sections.log).toContain('Spec adjusted');
    expect(unlocked.ticket.frontmatter.history.some((h) => h.action === 'unlock-test')).toBe(true);

    const cleanVerify = await workerForTicket.verify(id);
    expect(cleanVerify.ok).toBe(true);
    expect(cleanVerify.ticket.frontmatter.tdd?.verified?.ok).toBe(true);
    expect(cleanVerify.ticket.sections.report).toContain('unlocked (Spec adjusted)');
    expect(cleanVerify.ticket.sections.report).toContain('Initial report notes.');
  });
});
