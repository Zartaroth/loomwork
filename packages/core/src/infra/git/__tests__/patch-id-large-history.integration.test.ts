import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BacklogService,
  getTddRedSha,
  readBacklogConfig,
  writeBacklogConfig,
  type ActorContext,
  type TicketId,
} from '../../../index.ts';
import { READY_SPEC } from '../../../test-support/ready-spec.ts';
import { findRebasedCommitByPatchId } from '../patch-id.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];
const GENERATED_COMMITS = 36;
const GENERATED_LINES = 20_000;

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  return stdout.trim();
}

function actor(role: ActorContext['role'], name: ActorContext['actor']): ActorContext {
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

async function commitFile(repoDir: string, rel: string, content: string, msg: string) {
  const full = path.join(repoDir, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, 'utf8');
  await git(repoDir, ['add', rel]);
  await git(repoDir, ['commit', '-m', msg]);
  return git(repoDir, ['rev-parse', 'HEAD']);
}

/** Rewrites one ~1 MB generated file in every commit: each diff holds the file twice (~2 MB). */
async function buildLargeHistory(repoDir: string): Promise<void> {
  for (let commit = 0; commit < GENERATED_COMMITS; commit += 1) {
    const lines: string[] = [];
    for (let line = 0; line < GENERATED_LINES; line += 1) {
      lines.push(`generated ${commit} ${line} ${'x'.repeat(30)}`);
    }
    await commitFile(
      repoDir,
      'bundle/generated.js',
      `${lines.join('\n')}\n`,
      `chore: bundle ${commit}`,
    );
  }
}

async function setupRepo() {
  const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-patchid-large-'));
  tempRoots.push(repoDir);
  await git(repoDir, ['init', '-b', 'develop']);
  await git(repoDir, ['config', 'user.name', 'Test User']);
  await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
  await commitFile(repoDir, 'README.md', '# Test\n', 'chore: init');
  await buildLargeHistory(repoDir);
  return repoDir;
}

async function rebaseRedCommit(repoDir: string): Promise<{ orig: string; rebased: string }> {
  await git(repoDir, ['checkout', '-b', 'feature/rebased']);
  const orig = await commitFile(
    repoDir,
    'src/rebase.test.ts',
    "it('AC1', () => {\n  expect(1).toBe(1);\n});\n",
    'test: red before rebase',
  );
  await git(repoDir, ['checkout', 'develop']);
  await commitFile(repoDir, 'CHANGELOG.md', 'v1\n', 'docs: advance develop');
  await git(repoDir, ['checkout', 'feature/rebased']);
  await git(repoDir, ['rebase', 'develop']);
  return { orig, rebased: await git(repoDir, ['rev-parse', 'HEAD']) };
}

describe('patch-id search on a large history', () => {
  it('AC1: finds the rebased red commit without a buffer error', async () => {
    const repoDir = await setupRepo();
    const diffBytes = Number((await git(repoDir, ['log', '-p', '--format=', 'HEAD'])).length);
    expect(diffBytes).toBeGreaterThan(60 * 1024 * 1024);

    const { orig, rebased } = await rebaseRedCommit(repoDir);
    expect(rebased).not.toBe(orig);
    await expect(findRebasedCommitByPatchId(repoDir, orig, 'develop')).resolves.toBe(rebased);
  }, 180_000);

  it('AC2: verify accepts the rewritten red commit and red re-records it', async () => {
    const repoDir = await setupRepo();
    const orch = new BacklogService({
      cwd: repoDir,
      actorOverride: actor('orchestrator', 'orchestrator'),
      disablePush: true,
    });
    await orch.init({ name: 'patchid', prefix: 'LW', areas: ['core'] });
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

    const { ticket } = await orch.create({
      title: 'Rebased red',
      type: 'bug',
      size: 'S',
      area: ['core'],
      spec: `${READY_SPEC}\n- [ ] AC2 — Regression test reproduces the bug.`,
    });
    const id: TicketId = ticket.frontmatter.id;
    await orch.move(id, 'ready');
    await orch.assign(id, `ctx_${id}`, `sess_${id}`, repoDir);
    const worker = new BacklogService({
      cwd: repoDir,
      actorOverride: {
        ...actor('worker', 'worker:builder'),
        worktree: repoDir,
        ownedTicketId: id,
        dispatchId: `ctx_${id}`,
        sessionId: `sess_${id}`,
      },
      disablePush: true,
    });
    await worker.start(id);
    await worker.plan(id, '- [ ] T1 implement\n');
    await worker.planSubmit(id);
    await worker.report(id, 'Initial report notes.');

    await git(repoDir, ['checkout', '-b', 'feature/rebased']);
    const orig = await commitFile(
      repoDir,
      'src/rebase.test.ts',
      "it('AC1', () => {\n  expect(1).toBe(1);\n});\n",
      'test: red before rebase',
    );
    await worker.red(id, { commit: orig });
    await git(repoDir, ['checkout', 'develop']);
    await commitFile(repoDir, 'CHANGELOG.md', 'v1\n', 'docs: advance develop');
    await git(repoDir, ['checkout', 'feature/rebased']);
    await git(repoDir, ['rebase', 'develop']);
    const rebased = await git(repoDir, ['rev-parse', 'HEAD']);

    const verified = await worker.verify(id);
    expect(verified.ok).toBe(true);
    expect(verified.rebased).toBe(true);
    expect(verified.resolvedRedCommit).toBe(rebased);

    const rerecorded = await worker.red(id);
    expect(getTddRedSha(rerecorded.ticket.frontmatter.tdd!.red!)).toBe(rebased);
    expect(rerecorded.ticket.sections.log).toMatch(/rebas/i);

    // Rewriting the commit so nothing matches its patch-id keeps the refusal.
    await git(repoDir, ['reset', '--soft', 'develop']);
    await fs.writeFile(path.join(repoDir, 'src/rebase.test.ts'), "it('AC1', () => {});\n", 'utf8');
    await git(repoDir, ['add', '-A']);
    await git(repoDir, ['commit', '-m', 'test: rewritten']);
    await expect(worker.red(id)).rejects.toThrow(/unlock-test/);
  }, 180_000);
});
