import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BacklogError,
  BacklogService,
  parseTicket,
  readBacklogConfig,
  writeBacklogConfig,
  type ActorContext,
  type TicketId,
} from '../../index.ts';
import { READY_SPEC } from '../../test-support/ready-spec.ts';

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

  it('AC4: review gate enforces tdd policy for required, optional, and none', async () => {
    const { repoDir, orch, worker } = await setupRepo();

    // 1. required (feature M)
    const reqTicket = await prepareInProgressTicket(repoDir, orch, worker, {
      type: 'feature',
      size: 'M',
      title: 'Required policy',
    });
    const missingRedErr = await expectBacklogError(
      reqTicket.workerForTicket.review(reqTicket.id, 10),
    );
    expect(missingRedErr.code).toBe('VALIDATION_ERROR');
    expect(missingRedErr.message).toMatch(/red/i);

    await commitFile(
      repoDir,
      'src/req.test.ts',
      "it('AC1', () => {\n  expect(1).toBe(1);\n});\n",
      'test: req red',
    );
    await reqTicket.workerForTicket.red(reqTicket.id);

    const missingVerifyErr = await expectBacklogError(
      reqTicket.workerForTicket.review(reqTicket.id, 10),
    );
    expect(missingVerifyErr.code).toBe('VALIDATION_ERROR');
    expect(missingVerifyErr.message).toMatch(/verify/i);

    await commitFile(repoDir, 'src/req.ts', 'export const a = 1;\n', 'feat: impl');
    const firstVerify = await reqTicket.workerForTicket.verify(reqTicket.id);
    expect(firstVerify.ok).toBe(true);

    // A new code commit invalidates previous verify
    await commitFile(repoDir, 'src/req.ts', 'export const a = 2;\n', 'feat: tweak');
    const staleVerifyErr = await expectBacklogError(
      reqTicket.workerForTicket.review(reqTicket.id, 10),
    );
    expect(staleVerifyErr.code).toBe('VALIDATION_ERROR');
    expect(staleVerifyErr.message).toMatch(/verify/i);

    await reqTicket.workerForTicket.verify(reqTicket.id);
    const reviewedReq = await reqTicket.workerForTicket.review(reqTicket.id, 10);
    expect(reviewedReq.ticket.frontmatter.status).toBe('in-review');

    // 2. optional (feature S)
    const optWithoutRed = await prepareInProgressTicket(repoDir, orch, worker, {
      type: 'feature',
      size: 'S',
      title: 'Optional without red',
    });
    const reviewedOptNoRed = await optWithoutRed.workerForTicket.review(optWithoutRed.id, 11);
    expect(reviewedOptNoRed.ticket.frontmatter.status).toBe('in-review');

    const optWithRed = await prepareInProgressTicket(repoDir, orch, worker, {
      type: 'feature',
      size: 'S',
      title: 'Optional with red',
    });
    await commitFile(
      repoDir,
      'src/opt.test.ts',
      "it('AC1', () => {\n  expect(1).toBe(1);\n});\n",
      'test: opt red',
    );
    await optWithRed.workerForTicket.red(optWithRed.id);
    const optNeedVerifyErr = await expectBacklogError(
      optWithRed.workerForTicket.review(optWithRed.id, 12),
    );
    expect(optNeedVerifyErr.code).toBe('VALIDATION_ERROR');
    await optWithRed.workerForTicket.verify(optWithRed.id);
    const reviewedOptWithRed = await optWithRed.workerForTicket.review(optWithRed.id, 12);
    expect(reviewedOptWithRed.ticket.frontmatter.status).toBe('in-review');

    // 3. none (chore M)
    const noneTicket = await prepareInProgressTicket(repoDir, orch, worker, {
      type: 'chore',
      size: 'M',
      title: 'Chore policy none',
    });
    const reviewedNone = await noneTicket.workerForTicket.review(noneTicket.id, 13);
    expect(reviewedNone.ticket.frontmatter.status).toBe('in-review');
  });

  it('AC3/rebase: verify finds the rebased red commit via git patch-id, notes it in Report, and fails pointing to unlock-test when unmatched', async () => {
    const { repoDir, orch, worker } = await setupRepo();
    const { id, workerForTicket } = await prepareInProgressTicket(repoDir, orch, worker, {
      type: 'feature',
      size: 'M',
      title: 'Rebased red commit',
    });

    await git(repoDir, ['checkout', '-b', 'feature/rebased']);
    const origRedSha = await commitFile(
      repoDir,
      'src/rebase.test.ts',
      "it('AC1', () => {\n  expect(1).toBe(1);\n});\n",
      'test: red before rebase',
    );
    await workerForTicket.red(id, { commit: origRedSha });

    // Advance develop and rebase feature/rebased onto develop
    await git(repoDir, ['checkout', 'develop']);
    await commitFile(repoDir, 'CHANGELOG.md', 'v1\n', 'docs: advance develop');
    await git(repoDir, ['checkout', 'feature/rebased']);
    await git(repoDir, ['rebase', 'develop']);
    const rebasedSha = await git(repoDir, ['rev-parse', 'HEAD']);
    expect(rebasedSha).not.toBe(origRedSha);

    const verified = await workerForTicket.verify(id);
    expect(verified.ok).toBe(true);
    expect(verified.rebased).toBe(true);
    expect(verified.resolvedRedCommit).toBe(rebasedSha);
    expect(verified.ticket.sections.report).toMatch(/patch-id|rebas/i);

    // Now squash/rewrite the commit so no commit in HEAD history matches the recorded patch-id
    await git(repoDir, ['reset', '--soft', 'develop']);
    await fs.writeFile(
      path.join(repoDir, 'src/rebase.test.ts'),
      "it('AC1', () => {\n  expect(2).toBe(2);\n});\n",
      'utf8',
    );
    await git(repoDir, ['add', 'src/rebase.test.ts']);
    await git(repoDir, ['commit', '-m', 'test: rewritten diff']);

    const unmatchedErr = await expectBacklogError(workerForTicket.verify(id));
    expect(unmatchedErr.code).toBe('VALIDATION_ERROR');
    expect(unmatchedErr.message).toMatch(/unlock-test/i);
  });

  it('check: validates tdd frontmatter sha/paths, warns on in-review required ticket without red, and accepts tickets without tdd', async () => {
    const { backlogDir, orch } = await setupRepo();

    // Existing ticket without tdd frontmatter parses and passes check cleanly
    const { ticket: cleanTicket } = await orch.create({
      title: 'No tdd frontmatter',
      type: 'chore',
      size: 'S',
      area: ['core'],
      spec: READY_SPEC,
    });
    expect(cleanTicket.frontmatter.tdd).toBeUndefined();
    const initialCheck = await orch.check();
    expect(initialCheck.ok).toBe(true);

    // Manually simulate an in-review required ticket without red commit
    const { ticket: reviewTicket } = await orch.create({
      title: 'In review without red',
      type: 'feature',
      size: 'M',
      area: ['core'],
      spec: READY_SPEC,
    });
    const ticketFile = path.join(backlogDir, `tickets/${reviewTicket.frontmatter.id}.md`);
    const raw = await fs.readFile(ticketFile, 'utf8');
    const updatedRaw = raw
      .replace('status: backlog', 'status: in-review')
      .replace(
        'action: create\n    to: backlog',
        'action: create\n    to: backlog\n  - at: 2026-12-07T01:00:00.000Z\n    by: orchestrator\n    action: move\n    from: backlog\n    to: ready\n  - at: 2026-12-07T02:00:00.000Z\n    by: orchestrator\n    action: move\n    from: ready\n    to: planning\n  - at: 2026-12-07T03:00:00.000Z\n    by: orchestrator\n    action: move\n    from: planning\n    to: in-progress\n  - at: 2026-12-07T04:00:00.000Z\n    by: orchestrator\n    action: move\n    from: in-progress\n    to: in-review\n    pr: 1',
      );
    await fs.writeFile(ticketFile, updatedRaw, 'utf8');

    const warnCheck = await orch.check();
    expect(warnCheck.warnings.some((w) => w.ticketId === reviewTicket.frontmatter.id)).toBe(true);

    // Invalid tdd frontmatter (bad sha & traversal path) fails parseTicket and check
    const badRaw = updatedRaw.replace(
      'created:',
      'tdd:\n  red: not-a-sha\n  tests:\n    - ../escape.test.ts\ncreated:',
    );
    expect(() => parseTicket(badRaw)).toThrow();
    await fs.writeFile(ticketFile, badRaw, 'utf8');
    const badCheck = await orch.check();
    expect(badCheck.ok).toBe(false);
  });
});
