import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../../cli/main.ts';
import {
  BacklogError,
  BacklogService,
  parseTicket,
  readBacklogConfig,
  writeBacklogConfig,
  writeTicket,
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

function makeActor(
  role: ActorContext['role'],
  name: ActorContext['actor'],
  dispatchId: string | null = null,
): ActorContext {
  return {
    role,
    tier: role === 'worker' ? name.replace('worker:', '') : null,
    actor: name,
    ownedTicketId: null,
    rule: dispatchId ? 'orca-worker' : 'env',
    worktree: null,
    sessionId: null,
    dispatchId,
    terminalHandle: null,
    orcaAgent: null,
    reason: 'test',
  };
}

const ORCH = makeActor('orchestrator', 'orchestrator');

async function expectBacklogError(promise: Promise<unknown>): Promise<BacklogError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(BacklogError);
    return error as BacklogError;
  }
  throw new Error('Expected a BacklogError');
}

async function setupCriticalRepo(): Promise<{
  repoDir: string;
  backlogDir: string;
  orch: BacklogService;
}> {
  const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-critical-tester-'));
  tempRoots.push(repoDir);
  await git(repoDir, ['init', '-b', 'develop']);
  await git(repoDir, ['config', 'user.name', 'Test User']);
  await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Test\n', 'utf8');
  await git(repoDir, ['add', 'README.md']);
  await git(repoDir, ['commit', '-m', 'chore: init']);

  const orch = new BacklogService({ cwd: repoDir, actorOverride: ORCH, disablePush: true });
  await orch.init({ name: 'crit-test', prefix: 'LW', areas: ['core', 'security'] });
  const backlogDir = path.join(repoDir, '.loomwork');
  const config = await readBacklogConfig(backlogDir);
  config.tdd = {
    baseBranch: 'develop',
    criticalAreas: ['security'],
    relatedCommand: 'node -e "process.exit(0)"',
    testCommand: 'node -e "process.exit(0)"',
  };
  await writeBacklogConfig(backlogDir, config);
  await git(backlogDir, ['add', 'loomwork.yaml']);
  await git(backlogDir, ['commit', '-m', 'chore: configure criticalAreas']);
  return { repoDir, backlogDir, orch };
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

async function captureCli(
  argv: string[],
  serviceFactory: () => BacklogService,
): Promise<{ stdout: string; stderr: string; exitCode: number | undefined }> {
  let stdout = '';
  let stderr = '';
  const origOut = process.stdout.write.bind(process.stdout);
  const origErr = process.stderr.write.bind(process.stderr);
  const prevExitCode = process.exitCode;
  process.exitCode = undefined;
  process.stdout.write = ((chunk: string | Uint8Array) => {
    stdout += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    stderr += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    return true;
  }) as typeof process.stderr.write;

  try {
    await runCli(['node', 'lw', ...argv], { serviceFactory, onAfterWrite: () => {} });
    return {
      stdout,
      stderr,
      exitCode: typeof process.exitCode === 'number' ? process.exitCode : undefined,
    };
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
    process.exitCode = prevExitCode;
  }
}

async function moveTicketToInProgress(
  repoDir: string,
  orch: BacklogService,
  opts: {
    area: string[];
    size?: 'S' | 'M' | 'L';
    type?: 'feature' | 'chore';
    critical?: boolean;
    dispatch: string;
    role: 'solver' | 'builder';
  },
): Promise<{ id: TicketId; workerSvc: BacklogService }> {
  const { ticket } = await orch.create({
    title: `Ticket in ${opts.area.join(',')}`,
    type: opts.type ?? 'feature',
    size: opts.size ?? 'M',
    area: opts.area,
    role: opts.role,
    critical: opts.critical,
    spec: READY_SPEC,
  });
  const id = ticket.frontmatter.id;
  await orch.move(id, 'ready');
  await orch.assign(id, opts.dispatch, `sess_${opts.dispatch}`, repoDir);
  const workerSvc = new BacklogService({
    cwd: repoDir,
    actorOverride: {
      ...makeActor('worker', `worker:${opts.role}`, opts.dispatch),
      ownedTicketId: id,
      worktree: repoDir,
    },
    disablePush: true,
  });
  await workerSvc.start(id);
  await workerSvc.plan(id, '- [ ] T1 implement\n');
  await workerSvc.planSubmit(id);
  if ((opts.size ?? 'M') === 'L') {
    await orch.planApprove(id);
  }
  await workerSvc.report(id, 'Implementation report.');
  return { id, workerSvc };
}

describe('critical areas and separate-tester enforcement (AC1, AC2)', () => {
  it('AC1: show and dor mark critical tickets from criticalAreas or critical override', async () => {
    const { repoDir, orch } = await setupCriticalRepo();

    const byArea = (
      await orch.create({
        title: 'Area critical',
        type: 'feature',
        area: ['security'],
        spec: READY_SPEC,
      })
    ).ticket.frontmatter.id;
    const overriddenFalse = (
      await orch.create({
        title: 'Area overridden false',
        type: 'feature',
        area: ['security'],
        critical: false,
        spec: READY_SPEC,
      })
    ).ticket.frontmatter.id;
    const forcedTrue = (
      await orch.create({
        title: 'Core forced true',
        type: 'feature',
        area: ['core'],
        critical: true,
        spec: READY_SPEC,
      })
    ).ticket.frontmatter.id;

    const factory = () =>
      new BacklogService({ cwd: repoDir, actorOverride: ORCH, disablePush: true });

    const showArea = await captureCli(['show', byArea], factory);
    expect(showArea.stdout).toMatch(/cr[ií]tico/i);
    const showAreaJson = await captureCli(['show', byArea, '--json'], factory);
    expect(JSON.parse(showAreaJson.stdout).critical).toBe(true);

    const dorArea = await captureCli(['dor', byArea], factory);
    expect(dorArea.stdout).toMatch(/critical/i);
    const dorAreaJson = await captureCli(['dor', byArea, '--json'], factory);
    expect(JSON.parse(dorAreaJson.stdout).dor.critical).toBe(true);

    const showOverrideFalse = await captureCli(['show', overriddenFalse, '--json'], factory);
    expect(JSON.parse(showOverrideFalse.stdout).critical).toBe(false);
    const dorOverrideFalse = await captureCli(['dor', overriddenFalse, '--json'], factory);
    expect(JSON.parse(dorOverrideFalse.stdout).dor.critical).toBe(false);

    const showForcedTrue = await captureCli(['show', forcedTrue, '--json'], factory);
    expect(JSON.parse(showForcedTrue.stdout).critical).toBe(true);
    const dorForcedTrue = await captureCli(['dor', forcedTrue, '--json'], factory);
    expect(JSON.parse(dorForcedTrue.stdout).dor.critical).toBe(true);
  });

  it('AC2: review refuses same dispatch or actor on critical required ticket and allows different tester', async () => {
    const { repoDir, orch } = await setupCriticalRepo();

    // Critical required ticket: same dispatch does red and review -> refused
    const same = await moveTicketToInProgress(repoDir, orch, {
      area: ['security'],
      dispatch: 'ctx_same_1',
      role: 'builder',
    });
    const redSha1 = await commitFile(
      repoDir,
      'src/__tests__/crit1.test.ts',
      'expect(1).toBe(2);\n',
      'test: red crit1',
    );
    const afterRed = await same.workerSvc.red(same.id, { commit: redSha1 });
    expect(afterRed.ticket.frontmatter.tdd?.red).toEqual({
      sha: redSha1,
      by: 'worker:builder',
      dispatch: 'ctx_same_1',
    });
    await commitFile(repoDir, 'src/crit1.ts', 'export const a = 1;\n', 'feat: impl crit1');
    await same.workerSvc.verify(same.id);

    const sameErr = await expectBacklogError(same.workerSvc.review(same.id, 101));
    expect(sameErr.code).toBe('VALIDATION_ERROR');
    expect(sameErr.message).toMatch(/separate tester|same dispatch/i);

    // Reassign to a different dispatch -> allowed
    await orch.assign(same.id, 'ctx_builder_2', 'sess_builder_2', repoDir);
    const builder2 = new BacklogService({
      cwd: repoDir,
      actorOverride: {
        ...makeActor('worker', 'worker:builder', 'ctx_builder_2'),
        ownedTicketId: same.id,
        worktree: repoDir,
      },
      disablePush: true,
    });
    const reviewed = await builder2.review(same.id, 101);
    expect(reviewed.ticket.frontmatter.status).toBe('in-review');

    // Non-critical ticket: same dispatch allowed
    const nonCrit = await moveTicketToInProgress(repoDir, orch, {
      area: ['core'],
      dispatch: 'ctx_noncrit',
      role: 'builder',
    });
    await commitFile(
      repoDir,
      'src/__tests__/noncrit.test.ts',
      'expect(1).toBe(1);\n',
      'test: red noncrit',
    );
    await nonCrit.workerSvc.red(nonCrit.id);
    await commitFile(repoDir, 'src/noncrit.ts', 'export const b = 2;\n', 'feat: impl noncrit');
    await nonCrit.workerSvc.verify(nonCrit.id);
    const nonCritReviewed = await nonCrit.workerSvc.review(nonCrit.id, 102);
    expect(nonCritReviewed.ticket.frontmatter.status).toBe('in-review');
  });

  it('AC2: enforces manual mode actor check and handles legacy string red via history or fails closed when unknown', async () => {
    const { repoDir, backlogDir, orch } = await setupCriticalRepo();

    // Manual mode (dispatchId: null): same actor refused, different actor allowed
    const { ticket } = await orch.create({
      title: 'Manual mode critical',
      type: 'feature',
      size: 'M',
      area: ['core'],
      critical: true,
      role: 'solver',
      spec: READY_SPEC,
    });
    const manualId = ticket.frontmatter.id;
    await orch.move(manualId, 'ready');
    await orch.assign(manualId, 'ctx_manual_holder', 'sess_manual', repoDir);

    const manualSolver = new BacklogService({
      cwd: repoDir,
      actorOverride: {
        ...makeActor('worker', 'worker:solver', null),
        ownedTicketId: manualId,
        worktree: repoDir,
      },
      disablePush: true,
    });
    await manualSolver.start(manualId);
    await manualSolver.plan(manualId, '- [ ] T1 test\n');
    await manualSolver.planSubmit(manualId);
    await manualSolver.report(manualId, 'Manual report.');

    await commitFile(
      repoDir,
      'src/__tests__/manual.test.ts',
      'expect(1).toBe(1);\n',
      'test: manual',
    );
    const redManual = await manualSolver.red(manualId);
    expect(redManual.ticket.frontmatter.tdd?.red).toMatchObject({
      by: 'worker:solver',
      dispatch: null,
    });
    await commitFile(repoDir, 'src/manual.ts', 'export const m = 1;\n', 'feat: manual');
    await manualSolver.verify(manualId);

    const manualErr = await expectBacklogError(manualSolver.review(manualId, 201));
    expect(manualErr.code).toBe('VALIDATION_ERROR');
    expect(manualErr.message).toMatch(/separate tester|same actor/i);

    const manualBuilder = new BacklogService({
      cwd: repoDir,
      actorOverride: {
        ...makeActor('worker', 'worker:builder', null),
        ownedTicketId: manualId,
        worktree: repoDir,
      },
      disablePush: true,
    });
    const manualReviewOk = await manualBuilder.review(manualId, 201);
    expect(manualReviewOk.ticket.frontmatter.status).toBe('in-review');

    // Legacy string red without red history entry -> fails closed with unknown author message
    const legacyNoHistory = await moveTicketToInProgress(repoDir, orch, {
      area: ['security'],
      dispatch: 'ctx_legacy',
      role: 'builder',
    });
    const headSha = await commitFile(
      repoDir,
      'src/__tests__/legacy.test.ts',
      'expect(1).toBe(1);\n',
      'test: legacy',
    );
    const loaded = parseTicket(
      await fs.readFile(path.join(backlogDir, `tickets/${legacyNoHistory.id}.md`), 'utf8'),
    );
    await writeTicket(backlogDir, {
      ...loaded,
      frontmatter: {
        ...loaded.frontmatter,
        tdd: {
          red: headSha,
          tests: ['src/__tests__/legacy.test.ts'],
          verified: { at: '2026-12-07T12:00:00.000Z', ok: true, commit: headSha },
        },
      },
    });
    const unknownErr = await expectBacklogError(
      legacyNoHistory.workerSvc.review(legacyNoHistory.id, 301),
    );
    expect(unknownErr.code).toBe('VALIDATION_ERROR');
    expect(unknownErr.message).toMatch(/unknown|red/i);
  });
});
