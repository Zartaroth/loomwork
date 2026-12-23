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

// `process.env.TRACE_FILE` below is text inside the fake runner script, not an env this test builds:
// the test spawns nothing, and the runner only needs node.
async function writeTraceRunner(repoDir: string): Promise<string> {
  const scriptPath = path.join(repoDir, 'trace-runner.mjs');
  await fs.writeFile(
    scriptPath,
    [
      "import fs from 'node:fs';",
      'const [mode, ...rest] = process.argv.slice(2);',
      'const traceFile = process.env.TRACE_FILE;',
      'if (traceFile) {',
      "  fs.appendFileSync(traceFile, JSON.stringify({ mode, args: rest }) + '\\n', 'utf8');",
      '}',
      "if (mode === 'check-fail') { console.error('check failed'); process.exit(1); }",
      "console.log('ok');",
    ].join('\n'),
    'utf8',
  );
  await git(repoDir, ['add', 'trace-runner.mjs']);
  await git(repoDir, ['commit', '-m', 'chore: add trace runner']);
  return scriptPath;
}

async function setupRepo(): Promise<{
  repoDir: string;
  backlogDir: string;
  traceFile: string;
  scriptPath: string;
  orch: BacklogService;
  worker: BacklogService;
}> {
  const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-verify-no-red-'));
  tempRoots.push(repoDir);
  await git(repoDir, ['init', '-b', 'develop']);
  await git(repoDir, ['config', 'user.name', 'Test User']);
  await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Test\n', 'utf8');
  await git(repoDir, ['add', 'README.md']);
  await git(repoDir, ['commit', '-m', 'chore: init']);

  const scriptPath = await writeTraceRunner(repoDir);
  const traceFile = path.join(repoDir, '.verify-trace.jsonl');

  const orch = new BacklogService({ cwd: repoDir, actorOverride: ORCH, disablePush: true });
  await orch.init({ name: 'no-red-test', prefix: 'LW', areas: ['core'] });
  const backlogDir = path.join(repoDir, '.loomwork');
  const config = await readBacklogConfig(backlogDir);
  config.tdd = {
    baseBranch: 'develop',
    relatedCommand: `TRACE_FILE=${traceFile} node ${scriptPath} pass-related {files}`,
    testCommand: `TRACE_FILE=${traceFile} node ${scriptPath} pass-all {base}`,
    checks: {
      core: [`TRACE_FILE=${traceFile} node ${scriptPath} check-ok core-lint`],
    },
  };
  await writeBacklogConfig(backlogDir, config);
  await git(backlogDir, ['add', 'loomwork.yaml']);
  await git(backlogDir, ['commit', '-m', 'chore: configure verify commands']);

  const worker = new BacklogService({
    cwd: repoDir,
    actorOverride: { ...WORKER, worktree: repoDir },
    disablePush: true,
  });
  return { repoDir, backlogDir, traceFile, scriptPath, orch, worker };
}

async function prepareInProgressTicket(
  repoDir: string,
  orch: BacklogService,
  worker: BacklogService,
  opts: { type: 'feature' | 'chore'; size: 'S' | 'M'; title: string },
): Promise<{ id: TicketId; workerForTicket: BacklogService }> {
  const { ticket } = await orch.create({
    title: opts.title,
    type: opts.type,
    size: opts.size,
    area: ['core'],
    spec: READY_SPEC,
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
  await ownedWorker.plan(id, '- [ ] T1 execute task\n');
  await ownedWorker.planSubmit(id);
  return { id, workerForTicket: ownedWorker };
}

describe('verify without a red commit (LW-0034)', () => {
  it('AC1: verify runs checks and writes Evidence and no-red line for none and optional policies, failing on check failure', async () => {
    const { repoDir, backlogDir, traceFile, scriptPath, orch, worker } = await setupRepo();

    // 1. Policy none (chore S) without red commit
    const noneTicket = await prepareInProgressTicket(repoDir, orch, worker, {
      type: 'chore',
      size: 'S',
      title: 'Chore without red',
    });
    const mergeBaseSha = await git(repoDir, ['merge-base', 'develop', 'HEAD']);
    const headSha = await git(repoDir, ['rev-parse', 'HEAD']);

    const verifiedNone = await noneTicket.workerForTicket.verify(noneTicket.id);
    expect(verifiedNone.ok).toBe(true);
    expect(verifiedNone.contractOk).toBe(true);
    expect(verifiedNone.redCommit).toBeNull();
    expect(verifiedNone.resolvedRedCommit).toBeNull();
    expect(verifiedNone.rebased).toBe(false);
    expect(verifiedNone.files).toEqual([]);
    expect(verifiedNone.evidence).toHaveLength(2);

    const traceLines = (await fs.readFile(traceFile, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { mode: string; args: string[] });
    expect(traceLines).toEqual([
      { mode: 'pass-all', args: [mergeBaseSha] },
      { mode: 'check-ok', args: ['core-lint'] },
    ]);

    expect(verifiedNone.ticket.frontmatter.tdd).toBeUndefined();
    expect(verifiedNone.ticket.sections.log).toContain('verify ok');
    expect(verifiedNone.ticket.sections.log).toContain('policy none');
    expect(verifiedNone.ticket.sections.log).toContain(headSha.slice(0, 7));

    const reportNone = verifiedNone.ticket.sections.report;
    expect(reportNone).toContain('### Test contract');
    expect(reportNone).toContain('Test contract: no red commit (policy none)');
    expect(reportNone).toContain('### Evidence');
    expect(reportNone).toContain('| Command | Result | Duration | Log |');
    expect(reportNone).toContain(`.loomwork/runs/${noneTicket.id}/1.log`);

    const afterReport = await noneTicket.workerForTicket.report(noneTicket.id, 'Chore summary.');
    expect(afterReport.ticket.sections.report).toContain('Chore summary.');
    expect(afterReport.ticket.sections.report).toContain(
      'Test contract: no red commit (policy none)',
    );
    expect(afterReport.ticket.sections.report).toContain('### Evidence');

    // 2. Policy optional (feature S) without red commit
    const optTicket = await prepareInProgressTicket(repoDir, orch, worker, {
      type: 'feature',
      size: 'S',
      title: 'Optional S without red',
    });
    const verifiedOpt = await optTicket.workerForTicket.verify(optTicket.id);
    expect(verifiedOpt.ok).toBe(true);
    expect(verifiedOpt.ticket.sections.report).toContain(
      'Test contract: no red commit (policy optional)',
    );
    expect(verifiedOpt.ticket.sections.report).toContain('### Evidence');
    expect(verifiedOpt.ticket.frontmatter.tdd).toBeUndefined();
    expect(verifiedOpt.ticket.sections.log).toContain('verify ok');
    expect(verifiedOpt.ticket.sections.log).toContain('policy optional');

    // Review gate remains unchanged for optional without red
    const reviewedOpt = await optTicket.workerForTicket.review(optTicket.id, 15);
    expect(reviewedOpt.ticket.frontmatter.status).toBe('in-review');

    // 3. Failing check fails verify on a none ticket without red
    const failCfg = await readBacklogConfig(backlogDir);
    failCfg.tdd = {
      ...failCfg.tdd,
      checks: {
        core: [`TRACE_FILE=${traceFile} node ${scriptPath} check-fail core-lint`],
      },
    };
    await writeBacklogConfig(backlogDir, failCfg);
    await git(backlogDir, ['add', 'loomwork.yaml']);
    await git(backlogDir, ['commit', '-m', 'chore: configure failing check']);

    const failedVerify = await noneTicket.workerForTicket.verify(noneTicket.id);
    expect(failedVerify.ok).toBe(false);
    expect(failedVerify.contractOk).toBe(true);
    expect(failedVerify.ticket.frontmatter.tdd).toBeUndefined();
    expect(failedVerify.ticket.sections.log).toContain('verify failed');
    expect(failedVerify.ticket.sections.report).toContain('fail');
    expect(failedVerify.ticket.sections.report).toContain(
      'Test contract: no red commit (policy none)',
    );
  });

  it('AC2: verify refuses required ticket without red commit', async () => {
    const { repoDir, orch, worker } = await setupRepo();

    const reqTicket = await prepareInProgressTicket(repoDir, orch, worker, {
      type: 'feature',
      size: 'M',
      title: 'Required M without red',
    });

    const err = await expectBacklogError(reqTicket.workerForTicket.verify(reqTicket.id));
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.message).toMatch(/has no recorded red commit/i);
  });
});
