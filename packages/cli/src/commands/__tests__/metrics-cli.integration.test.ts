import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService, serializeTicket, type ActorContext, type Ticket } from '@loomwork/core';
import { isolatedCliEnv } from '../../__tests__/support/isolated-env.ts';
import { runCli } from '../../main.ts';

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
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'metrics-cli-test',
};

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd, env: isolatedCliEnv() });
}

interface Fixture {
  id: string;
  role: string;
  size: string;
  doneAt: string;
  steps: [string, string, string][];
}

function ticketText(f: Fixture): string {
  const entries = [
    { at: '2026-03-02T00:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
    ...f.steps.map(([at, from, to]) => ({ at, by: 'worker:solver', action: 'move', from, to })),
  ];
  const ticket = {
    frontmatter: {
      id: f.id,
      title: `Ticket ${f.id}`,
      type: 'feature',
      phase: null,
      area: ['core'],
      role: f.role,
      size: f.size,
      priority: 'media',
      status: 'done',
      deps: [],
      parent: null,
      assignee: null,
      branch: null,
      pr: null,
      github: null,
      created: { at: '2026-03-02T00:00:00.000Z', by: 'orchestrator' },
      history: entries,
    },
    body: '## Spec\n\nx\n\n## Plan\n\n## Log\n\n## Report\n',
  };
  return serializeTicket(ticket as unknown as Ticket);
}

async function createRepo(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-metrics-cli-'));
  tempRoots.push(dir);
  await git(dir, ['init', '-b', 'develop']);
  await git(dir, ['config', 'user.name', 'Test']);
  await git(dir, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(dir, 'README.md'), '# Metrics\n', 'utf8');
  await git(dir, ['add', 'README.md']);
  await git(dir, ['commit', '-m', 'chore: init']);
  await new BacklogService({ cwd: dir, actorOverride: OPUS, disablePush: true }).init({
    name: 'metrics-test',
    prefix: 'LW',
    areas: ['core'],
  });
  const fixtures: Fixture[] = [
    {
      id: 'LW-0001',
      role: 'solver',
      size: 'M',
      doneAt: '2026-03-03T00:00:00.000Z',
      steps: [
        ['2026-03-02T06:00:00.000Z', 'ready', 'in-progress'],
        ['2026-03-03T00:00:00.000Z', 'in-progress', 'done'],
      ],
    },
    {
      id: 'LW-0002',
      role: 'builder',
      size: 'S',
      doneAt: '2026-03-20T00:00:00.000Z',
      steps: [
        ['2026-03-10T00:00:00.000Z', 'ready', 'in-progress'],
        ['2026-03-20T00:00:00.000Z', 'in-progress', 'done'],
      ],
    },
  ];
  for (const f of fixtures) {
    await fs.writeFile(path.join(dir, '.loomwork', 'tickets', `${f.id}.md`), ticketText(f), 'utf8');
  }
  return dir;
}

async function lw(
  cwd: string,
  args: string[],
): Promise<{ stdout: string; stderr: string; exitCode: number | undefined }> {
  let stdout = '';
  let stderr = '';
  const origOut = process.stdout.write.bind(process.stdout);
  const origErr = process.stderr.write.bind(process.stderr);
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
    await runCli(['node', 'lw', ...args], {
      serviceFactory: () => new BacklogService({ cwd, actorOverride: OPUS, disablePush: true }),
      onAfterWrite: () => {},
    });
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
  }
  const exitCode = process.exitCode;
  process.exitCode = undefined;
  return { stdout, stderr, exitCode };
}

interface MetricsJson {
  ok: boolean;
  metrics: {
    version: number;
    group: string;
    since: string | null;
    tickets: { id: string }[];
    groups: { key: string; tickets: number }[];
    totals: { leadTime: { medianMs: number | null } };
    throughput: { week: string; done: number }[];
  };
}

describe('loomwork metrics (AC2)', () => {
  it('prints a compact table grouped by role by default', async () => {
    const repo = await createRepo();
    const res = await lw(repo, ['metrics']);
    expect(res.exitCode).toBeUndefined();
    expect(res.stdout).toContain('role');
    expect(res.stdout).toContain('solver');
    expect(res.stdout).toContain('builder');
    expect(res.stdout).toMatch(/lead/i);
    expect(res.stdout).toMatch(/cycle/i);
    expect(res.stdout).toMatch(/throughput/i);
  });

  it('prints stable JSON with a version field', async () => {
    const repo = await createRepo();
    const first = await lw(repo, ['metrics', '--json']);
    const second = await lw(repo, ['metrics', '--json']);
    expect(first.stdout).toBe(second.stdout);
    const parsed = JSON.parse(first.stdout) as MetricsJson;
    expect(parsed.ok).toBe(true);
    expect(parsed.metrics.version).toBe(1);
    expect(parsed.metrics.group).toBe('role');
    expect(parsed.metrics.since).toBeNull();
    expect(parsed.metrics.tickets.map((t) => t.id)).toEqual(['LW-0001', 'LW-0002']);
    expect(parsed.metrics.groups.map((g) => g.key)).toEqual(['builder', 'solver']);
    // LW-0001 lead time 24h, LW-0002 lead time 18 days: median is the mean of both.
    expect(parsed.metrics.totals.leadTime.medianMs).toBe((24 * 3600_000 + 18 * 86_400_000) / 2);
    expect(parsed.metrics.throughput).toEqual([
      { week: '2026-03-02', done: 1 },
      { week: '2026-03-09', done: 0 },
      { week: '2026-03-16', done: 1 },
    ]);
  });

  it('--since keeps tickets finished on or after the date', async () => {
    const repo = await createRepo();
    const res = await lw(repo, ['metrics', '--since', '2026-03-10', '--json']);
    const parsed = JSON.parse(res.stdout) as MetricsJson;
    expect(parsed.metrics.since).toBe('2026-03-10T00:00:00.000Z');
    expect(parsed.metrics.tickets.map((t) => t.id)).toEqual(['LW-0002']);
  });

  it('--group changes the grouping', async () => {
    const repo = await createRepo();
    const res = await lw(repo, ['metrics', '--group', 'size', '--json']);
    const parsed = JSON.parse(res.stdout) as MetricsJson;
    expect(parsed.metrics.group).toBe('size');
    expect(parsed.metrics.groups.map((g) => g.key)).toEqual(['M', 'S']);
  });

  it('rejects an unknown group and an invalid date', async () => {
    const repo = await createRepo();
    const badGroup = await lw(repo, ['metrics', '--group', 'colour']);
    expect(badGroup.exitCode).not.toBeUndefined();
    expect(badGroup.stderr).toMatch(/group/i);
    const badDate = await lw(repo, ['metrics', '--since', 'yesterday-ish']);
    expect(badDate.exitCode).not.toBeUndefined();
    expect(badDate.stderr).toMatch(/since/i);
  });
});
