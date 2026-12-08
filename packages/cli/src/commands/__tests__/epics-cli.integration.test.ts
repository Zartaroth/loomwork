import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import type { ActorContext } from '@loomwork/core';
import { BacklogService } from '@loomwork/core';
import { FakeGitHubPort } from '../../../../core/src/github/__tests__/fake-github-port.ts';
import { FIVOLD_INIT_OPTIONS } from '../../../../core/src/test-support/fivold.ts';
import { runCli } from '../../main.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

afterEach(async () => {
  process.exitCode = undefined;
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
  reason: 'cli-test',
};

const AGY: ActorContext = {
  role: 'worker',
  tier: 'builder',
  actor: 'worker:builder',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: 'sess-agy',
  dispatchId: 'ctx_agy',
  terminalHandle: 'term_agy',
  orcaAgent: 'antigravity/gemini-4-hydrogen',
  reason: 'cli-test',
};

async function createRepo(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-epics-cli-'));
  tempRoots.push(dir);
  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: dir });
  await fs.writeFile(path.join(dir, 'README.md'), '# CLI Test\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: dir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: dir });
  await new BacklogService({ cwd: dir, actorOverride: OPUS, disablePush: true }).init(
    FIVOLD_INIT_OPTIONS,
  );
  return dir;
}

async function execCli(
  cwd: string,
  actor: ActorContext,
  args: string[],
): Promise<{ stdout: string; stderr: string; exitCode: number | undefined }> {
  const out: string[] = [];
  const err: string[] = [];
  const origOut = process.stdout.write.bind(process.stdout);
  const origErr = process.stderr.write.bind(process.stderr);
  process.exitCode = undefined;
  process.stdout.write = ((chunk: string | Uint8Array) => {
    out.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    err.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    return true;
  }) as typeof process.stderr.write;

  try {
    await runCli(['node', 'lw', ...args], {
      serviceFactory: () => new BacklogService({ cwd, actorOverride: actor, disablePush: true }),
      githubFactory: () => new FakeGitHubPort(),
      onAfterWrite: () => {},
    });
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
  }

  const exitCode = process.exitCode;
  process.exitCode = undefined;
  return { stdout: out.join(''), stderr: err.join(''), exitCode };
}

describe('Epic CLI and --epic on tickets', () => {
  it('runs epic create/edit/list/show/close/reopen/discard and create/edit/list/show with --epic', async () => {
    const repoDir = await createRepo();
    const bodyFile = path.join(repoDir, 'epic-body.md');
    await fs.writeFile(bodyFile, '## Goal\n\nShip CLI.\n', 'utf8');

    const created = await execCli(repoDir, OPUS, [
      'epic',
      'create',
      '--title',
      'CLI Epics',
      '--phase',
      '1',
      '--sdd',
      'docs/sdd/04-backlog-model.md#41-hierarchy',
      '--body-file',
      bodyFile,
    ]);
    expect(created.exitCode).toBeUndefined();
    expect(created.stdout).toContain('EPIC-01');

    const edited = await execCli(repoDir, OPUS, [
      'epic',
      'edit',
      'EPIC-01',
      '--title',
      'CLI Epics v2',
    ]);
    expect(edited.stdout).toContain('EPIC-01');

    const t1 = await execCli(repoDir, OPUS, [
      'create',
      '--title',
      'First epic ticket',
      '--type',
      'feature',
      '--phase',
      '1',
      '--area',
      'api',
      '--epic',
      'EPIC-01',
      '--json',
    ]);
    expect(t1.exitCode).toBeUndefined();
    const t1Json = JSON.parse(t1.stdout) as {
      ticket: { frontmatter: { id: string; epic: string } };
    };
    expect(t1Json.ticket.frontmatter.epic).toBe('EPIC-01');
    const t1Id = t1Json.ticket.frontmatter.id;

    const shownTicket = await execCli(repoDir, AGY, ['show', t1Id]);
    expect(shownTicket.exitCode).toBeUndefined();
    expect(shownTicket.stdout).toContain('EPIC-01 — CLI Epics v2');

    const listedTickets = await execCli(repoDir, OPUS, ['list', '--epic', 'EPIC-01']);
    expect(listedTickets.stdout).toContain(t1Id);

    const epicList = await execCli(repoDir, OPUS, ['epic', 'list', '--status', 'open']);
    expect(epicList.stdout).toContain('EPIC-01');
    expect(epicList.stdout).toContain('0/1');
    expect(epicList.stdout).toContain('CLI Epics v2');

    const epicShow = await execCli(repoDir, OPUS, ['epic', 'show', 'EPIC-01']);
    expect(epicShow.stdout).toContain('CLI Epics v2');
    expect(epicShow.stdout).toContain(t1Id);
    expect(epicShow.stdout).toContain('Ship CLI.');

    const refusedClose = await execCli(repoDir, OPUS, ['epic', 'close', 'EPIC-01']);
    expect(refusedClose.exitCode).toBe(1);

    const cleared = await execCli(repoDir, OPUS, ['edit', t1Id, '--epic', 'none', '--json']);
    expect(cleared.exitCode).toBeUndefined();
    expect(
      (JSON.parse(cleared.stdout) as { ticket: { frontmatter: { epic?: string } } }).ticket
        .frontmatter.epic,
    ).toBeUndefined();

    const closed = await execCli(repoDir, OPUS, ['epic', 'close', 'EPIC-01']);
    expect(closed.exitCode).toBeUndefined();

    const reopened = await execCli(repoDir, OPUS, ['epic', 'reopen', 'EPIC-01']);
    expect(reopened.exitCode).toBeUndefined();

    const discarded = await execCli(repoDir, OPUS, [
      'epic',
      'discard',
      'EPIC-01',
      '--reason',
      'obsolete',
    ]);
    expect(discarded.exitCode).toBeUndefined();

    const workerEpicList = await execCli(repoDir, AGY, ['epic', 'list']);
    expect(workerEpicList.exitCode).toBe(1);
    expect(workerEpicList.stderr).toContain('PERMISSION_DENIED');
  });
});
