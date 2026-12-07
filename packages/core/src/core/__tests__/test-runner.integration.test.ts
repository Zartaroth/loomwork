import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BacklogError,
  BacklogService,
  formatTestRunResult,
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

async function setupRepo(areas: string[] = ['core', 'cli', 'docs']): Promise<{
  repoDir: string;
  backlogDir: string;
  orch: BacklogService;
  worker: BacklogService;
}> {
  const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-test-runner-'));
  tempRoots.push(repoDir);
  await git(repoDir, ['init', '-b', 'develop']);
  await git(repoDir, ['config', 'user.name', 'Test User']);
  await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Test\n', 'utf8');
  await git(repoDir, ['add', 'README.md']);
  await git(repoDir, ['commit', '-m', 'chore: init']);

  const orch = new BacklogService({ cwd: repoDir, actorOverride: ORCH, disablePush: true });
  await orch.init({ name: 'runner-test', prefix: 'LW', areas });
  const worker = new BacklogService({
    cwd: repoDir,
    actorOverride: { ...WORKER, worktree: repoDir },
    disablePush: true,
  });
  return { repoDir, backlogDir: path.join(repoDir, '.loomwork'), orch, worker };
}

async function prepareTicket(
  repoDir: string,
  orch: BacklogService,
  worker: BacklogService,
  areas: string[],
): Promise<{ id: TicketId; workerForTicket: BacklogService }> {
  const { ticket } = await orch.create({
    title: 'Test runner ticket',
    type: 'feature',
    size: 'M',
    area: areas,
    spec: READY_SPEC,
  });
  const id = ticket.frontmatter.id;
  await orch.move(id, 'ready');
  await orch.assign(id, `ctx_${id}`, `sess_${id}`, repoDir);
  const workerForTicket = worker.asActor({
    ...WORKER,
    ownedTicketId: id,
    dispatchId: `ctx_${id}`,
    sessionId: `sess_${id}`,
  });
  await workerForTicket.start(id);
  await workerForTicket.plan(id, '- [ ] T1 implement\n');
  await workerForTicket.planSubmit(id);
  return { id, workerForTicket };
}

async function writeFakeRunnerScript(repoDir: string): Promise<string> {
  const scriptPath = path.join(repoDir, 'scripts/fake-runner.mjs');
  await fs.mkdir(path.dirname(scriptPath), { recursive: true });
  await fs.writeFile(
    scriptPath,
    `import fs from 'node:fs';
const mode = process.argv[2];
const args = process.argv.slice(3);
const traceFile = process.env.TRACE_FILE;
if (traceFile) {
  fs.appendFileSync(traceFile, JSON.stringify({ mode, args }) + '\\n', 'utf8');
}
if (mode === 'pass-related') {
  console.log(' RUN  v5.1.2 /tmp/repo');
  console.log(' ✓ src/a.test.ts (2 tests) 10ms');
  console.log('   ✓ passing detail that must stay out of compact output');
  console.log('');
  console.log(' Test Files  1 passed (1)');
  console.log('      Tests  2 passed (2)');
  console.log('   Duration  0.15s');
  process.exit(0);
}
if (mode === 'fail-related') {
  console.log(' RUN  v5.1.2 /tmp/repo');
  console.log(' ✓ src/ok.test.ts (1 test) 4ms');
  console.log(' ❯ src/broken.test.ts (1 test | 1 failed) 12ms');
  console.log('   × broken test > fails AC1');
  console.log('');
  console.log('⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯');
  console.log(' FAIL  src/broken.test.ts > broken test > fails AC1');
  console.log('AssertionError: expected 1 to be 2');
  console.log('⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯');
  console.log(' Test Files  1 failed | 1 passed (2)');
  console.log('      Tests  1 failed | 1 passed (2)');
  console.log('   Duration  0.22s');
  process.exit(1);
}
if (mode === 'pass-all') {
  console.log('All turbo tests passed for', args.join(' '));
  console.log(' Test Files  3 passed (3)');
  console.log('      Tests  9 passed (9)');
  console.log('   Duration  0.40s');
  process.exit(0);
}
if (mode === 'check-ok') {
  console.log('check ok:', args.join(' '));
  process.exit(0);
}
if (mode === 'check-fail') {
  console.error('lint error: unused variable');
  process.exit(1);
}
process.exit(0);
`,
    'utf8',
  );
  await git(repoDir, ['add', 'scripts/fake-runner.mjs']);
  await git(repoDir, ['commit', '-m', 'chore: add fake test runner']);
  return scriptPath;
}

describe('test runner and verify evidence (LW-0029)', () => {
  it('AC1: test runs related tests with compact output and writes full log, and ensures runs/ in .gitignore', async () => {
    const { repoDir, backlogDir, orch, worker } = await setupRepo();

    // init includes runs/ in .loomwork/.gitignore
    const initialGitignore = await fs.readFile(path.join(backlogDir, '.gitignore'), 'utf8');
    expect(initialGitignore.split(/\r?\n/)).toContain('runs/');

    // Simulate legacy .loomwork/.gitignore without runs/ to test first test-run enforcement
    const withoutRuns = initialGitignore
      .split(/\r?\n/)
      .filter((line) => line.trim() !== 'runs/')
      .join('\n');
    await fs.writeFile(path.join(backlogDir, '.gitignore'), withoutRuns, 'utf8');
    await git(backlogDir, ['add', '.gitignore']);
    await git(backlogDir, ['commit', '-m', 'test: remove runs/ from gitignore']);

    const scriptPath = await writeFakeRunnerScript(repoDir);
    const traceFile = path.join(repoDir, '.trace.jsonl');
    const config = await readBacklogConfig(backlogDir);
    config.tdd = {
      baseBranch: 'develop',
      relatedCommand: `TRACE_FILE=${traceFile} node ${scriptPath} pass-related {base} -- {files}`,
      testCommand: `TRACE_FILE=${traceFile} node ${scriptPath} pass-all {base}`,
    };
    await writeBacklogConfig(backlogDir, config);
    await git(backlogDir, ['add', 'loomwork.yaml']);
    await git(backlogDir, ['commit', '-m', 'chore: configure test commands']);

    const { id, workerForTicket } = await prepareTicket(repoDir, orch, worker, ['core']);

    await git(repoDir, ['checkout', '-b', 'feature/lw-0001']);
    const mergeBaseSha = await git(repoDir, ['merge-base', 'develop', 'HEAD']);

    // No changed files yet -> skips without running
    const skipped = await workerForTicket.test(id);
    expect(skipped.ok).toBe(true);
    expect(skipped.skipped).toBe(true);
    expect(skipped.changedFiles).toEqual([]);
    expect(skipped.logPath).toBeNull();

    // Verify runs/ was ensured in .gitignore on first test run and committed
    const updatedGitignore = await fs.readFile(path.join(backlogDir, '.gitignore'), 'utf8');
    expect(updatedGitignore.split(/\r?\n/)).toContain('runs/');

    // Committed change + uncommitted working tree change + untracked file
    await fs.writeFile(path.join(repoDir, 'committed.ts'), 'export const c = 1;\n', 'utf8');
    await git(repoDir, ['add', 'committed.ts']);
    await git(repoDir, ['commit', '-m', 'feat: committed change']);
    await fs.writeFile(path.join(repoDir, 'README.md'), '# Modified\n', 'utf8');
    await fs.writeFile(path.join(repoDir, 'untracked.ts'), 'export const u = 2;\n', 'utf8');

    const passed = await workerForTicket.test(id);
    expect(passed.ok).toBe(true);
    expect(passed.skipped).toBe(false);
    expect(passed.baseCommit).toBe(mergeBaseSha);
    expect(passed.changedFiles).toEqual(['README.md', 'committed.ts', 'untracked.ts']);
    expect(passed.logPath).toBe(`.loomwork/runs/${id}/1.log`);

    const fullPassLog = await fs.readFile(path.join(repoDir, passed.logPath!), 'utf8');
    expect(fullPassLog).toContain('passing detail that must stay out of compact output');

    const compactPass = formatTestRunResult(passed);
    expect(compactPass).not.toContain('passing detail that must stay out of compact output');
    expect(compactPass.split('\n')).toHaveLength(1);
    expect(compactPass).toContain(`.loomwork/runs/${id}/1.log`);

    // Failing test run prints only failures and summary, writes 2.log
    const cfgFail = await readBacklogConfig(backlogDir);
    cfgFail.tdd = {
      ...cfgFail.tdd,
      relatedCommand: `TRACE_FILE=${traceFile} node ${scriptPath} fail-related {base} -- {files}`,
    };
    await writeBacklogConfig(backlogDir, cfgFail);
    await git(backlogDir, ['add', 'loomwork.yaml']);
    await git(backlogDir, ['commit', '-m', 'chore: configure failing command']);

    const failed = await workerForTicket.test(id);
    expect(failed.ok).toBe(false);
    expect(failed.logPath).toBe(`.loomwork/runs/${id}/2.log`);
    const compactFail = formatTestRunResult(failed);
    expect(compactFail).toContain('FAIL  src/broken.test.ts');
    expect(compactFail).toContain('AssertionError: expected 1 to be 2');
    expect(compactFail).not.toContain('src/ok.test.ts');
    expect(compactFail).toContain(`.loomwork/runs/${id}/2.log`);

    // --all runs testCommand and writes 3.log
    const allRun = await workerForTicket.test(id, { all: true });
    expect(allRun.ok).toBe(true);
    expect(allRun.all).toBe(true);
    expect(allRun.logPath).toBe(`.loomwork/runs/${id}/3.log`);
    const traceLines = (await fs.readFile(traceFile, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { mode: string; args: string[] });
    expect(traceLines.at(-1)).toEqual({ mode: 'pass-all', args: [mergeBaseSha] });
  });

  it('AC2: verify runs contract tests, affected tests, and area checks once, writes Evidence table, and fails on failing check', async () => {
    const { repoDir, backlogDir, orch, worker } = await setupRepo();
    const scriptPath = await writeFakeRunnerScript(repoDir);
    const traceFile = path.join(repoDir, '.verify-trace.jsonl');

    const config = await readBacklogConfig(backlogDir);
    config.tdd = {
      baseBranch: 'develop',
      relatedCommand: `TRACE_FILE=${traceFile} node ${scriptPath} pass-related {files}`,
      testCommand: `TRACE_FILE=${traceFile} node ${scriptPath} pass-all {base}`,
      checks: {
        core: [
          `TRACE_FILE=${traceFile} node ${scriptPath} check-ok shared-lint`,
          `TRACE_FILE=${traceFile} node ${scriptPath} check-ok core-typecheck`,
        ],
        cli: [
          `TRACE_FILE=${traceFile} node ${scriptPath} check-ok shared-lint`,
          `TRACE_FILE=${traceFile} node ${scriptPath} check-ok cli-check`,
        ],
        docs: [`TRACE_FILE=${traceFile} node ${scriptPath} check-ok docs-only`],
      },
    };
    await writeBacklogConfig(backlogDir, config);
    await git(backlogDir, ['add', 'loomwork.yaml']);
    await git(backlogDir, ['commit', '-m', 'chore: configure verify commands']);

    const { id, workerForTicket } = await prepareTicket(repoDir, orch, worker, ['core', 'cli']);
    await git(repoDir, ['checkout', '-b', 'feature/verify-demo']);
    const mergeBaseSha = await git(repoDir, ['merge-base', 'develop', 'HEAD']);

    await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(repoDir, 'src/feat.test.ts'),
      "import { expect, it } from 'vitest';\nit('AC1', () => {\n  expect(1).toBe(1);\n});\n",
      'utf8',
    );
    await git(repoDir, ['add', 'src/feat.test.ts']);
    await git(repoDir, ['commit', '-m', 'test: red']);
    await workerForTicket.red(id);

    const verified = await workerForTicket.verify(id);
    expect(verified.ok).toBe(true);
    expect(verified.evidence).toHaveLength(5);

    const traceLines = (await fs.readFile(traceFile, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { mode: string; args: string[] });

    // Order: contract tests -> testCommand -> area checks (deduplicated, docs excluded)
    expect(traceLines).toEqual([
      { mode: 'pass-related', args: ['src/feat.test.ts'] },
      { mode: 'pass-all', args: [mergeBaseSha] },
      { mode: 'check-ok', args: ['shared-lint'] },
      { mode: 'check-ok', args: ['core-typecheck'] },
      { mode: 'check-ok', args: ['cli-check'] },
    ]);

    const report = verified.ticket.sections.report;
    expect(report).toContain('### Test contract');
    expect(report).toContain('### Evidence');
    expect(report).toContain('| Command | Result | Duration | Log |');
    expect(report).toContain(`.loomwork/runs/${id}/1.log`);
    expect(report).toContain(`.loomwork/runs/${id}/5.log`);

    // Failing check fails verify and blocks review
    const failCfg = await readBacklogConfig(backlogDir);
    failCfg.tdd = {
      ...failCfg.tdd,
      checks: {
        core: [`TRACE_FILE=${traceFile} node ${scriptPath} check-fail lint`],
      },
    };
    await writeBacklogConfig(backlogDir, failCfg);
    await git(backlogDir, ['add', 'loomwork.yaml']);
    await git(backlogDir, ['commit', '-m', 'chore: configure failing check']);

    const failedVerify = await workerForTicket.verify(id);
    expect(failedVerify.ok).toBe(false);
    expect(failedVerify.ticket.frontmatter.tdd?.verified?.ok).toBe(false);
    expect(failedVerify.ticket.sections.report).toContain('fail');

    const reviewErr = await expectBacklogError(workerForTicket.review(id, 42));
    expect(reviewErr.code).toBe('VALIDATION_ERROR');
  });

  it('AC3: CLI test and verify resolve base branch fallback and return non-zero exit code on failure', async () => {
    const { repoDir, backlogDir, orch, worker } = await setupRepo();
    const scriptPath = await writeFakeRunnerScript(repoDir);

    // No tdd.baseBranch set -> falls back to local develop branch
    const config = await readBacklogConfig(backlogDir);
    config.tdd = {
      relatedCommand: `node ${scriptPath} fail-related {files}`,
      testCommand: `node ${scriptPath} pass-all {base}`,
    };
    await writeBacklogConfig(backlogDir, config);
    await git(backlogDir, ['add', 'loomwork.yaml']);
    await git(backlogDir, ['commit', '-m', 'chore: omit baseBranch']);

    const { id } = await prepareTicket(repoDir, orch, worker, ['core']);
    await git(repoDir, ['checkout', '-b', 'feature/cli-test']);
    await fs.writeFile(path.join(repoDir, 'changed.ts'), 'export const x = 1;\n', 'utf8');
    await git(repoDir, ['add', 'changed.ts']);
    await git(repoDir, ['commit', '-m', 'feat: change']);

    const coreRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    const cliMain = path.join(coreRoot, 'src/cli/main.ts');
    const tsxCli = path.join(coreRoot, 'node_modules/tsx/dist/cli.mjs');
    const cleanEnv = { ...process.env };
    delete cleanEnv.INIT_CWD;
    delete cleanEnv.ORCA_AGENT_SESSION_ID;
    delete cleanEnv.ORCA_TERMINAL_HANDLE;
    let exitCode = 0;
    let stdout: string;
    try {
      const res = await execFileAsync(process.execPath, [tsxCli, cliMain, 'test', id], {
        cwd: repoDir,
        env: cleanEnv,
        encoding: 'utf8',
      });
      stdout = res.stdout;
    } catch (error) {
      const err = error as { code?: number | string; stdout?: string };
      exitCode = typeof err.code === 'number' ? err.code : 1;
      stdout = err.stdout ?? '';
    }
    expect(stdout).toContain('FAIL  src/broken.test.ts');
    expect(exitCode).toBe(1);
    expect(stdout).toContain(`.loomwork/runs/${id}/1.log`);
  });
});
