import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import {
  serializeBacklogConfig,
  serializeTicket,
  serializeTicketSections,
} from '../../domain/codec.ts';
import type { Ticket } from '../../domain/types.ts';
import { runBacklogCheck } from '../../core/check.ts';
import { buildBacklogConfig } from '../../core/init-config.ts';

const execFileAsync = promisify(execFile);

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const LW_SCRIPT = path.join(ROOT_DIR, 'scripts/lw.mjs');
const LOOMWORK_V1_FIXTURE_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../core/__tests__/fixtures/loomwork-v1-backlog',
);

const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

function cleanCliEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    BACKLOG_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_PUSH: '1',
    ...overrides,
  };
  for (const key of ['ORCA_AGENT_SESSION_ID', 'ORCA_TERMINAL_HANDLE', 'VITEST']) {
    delete env[key];
  }
  return env;
}

async function runLw(
  args: string[],
  cwd: string,
  envOverrides: NodeJS.ProcessEnv = {},
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync(process.execPath, [LW_SCRIPT, ...args], {
    cwd,
    env: cleanCliEnv({ INIT_CWD: cwd, ...envOverrides }),
    encoding: 'utf8',
  });
}

async function createLoomworkV1Repo(): Promise<{ repoDir: string; loomworkDir: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-migrate-v2-'));
  tempRoots.push(root);
  const repoDir = path.join(root, 'repo');
  await fs.mkdir(repoDir);
  await git(repoDir, ['init', '-b', 'develop']);
  await git(repoDir, ['config', 'user.name', 'Test User']);
  await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Loomwork\n', 'utf8');
  await git(repoDir, ['add', 'README.md']);
  await git(repoDir, ['commit', '-m', 'chore: init repo']);

  const loomworkDir = path.join(repoDir, '.loomwork');
  await git(repoDir, ['worktree', 'add', '--orphan', '-b', 'loomwork', loomworkDir]);
  await fs.cp(LOOMWORK_V1_FIXTURE_DIR, loomworkDir, { recursive: true });
  await git(loomworkDir, ['add', '-A']);
  await git(loomworkDir, ['commit', '-m', 'chore(backlog): seed v1 fixture']);

  return { repoDir, loomworkDir };
}

const ENGLISH_STATES = new Set([
  'proposed',
  'backlog',
  'ready',
  'planning',
  'plan-review',
  'in-progress',
  'blocked',
  'in-review',
  'done',
  'discarded',
]);

describe('AC2: migration 0002-english-states on real v1 backlog fixture', () => {
  it('supports --dry-run without modifying files or git history', async () => {
    const { repoDir, loomworkDir } = await createLoomworkV1Repo();
    const headBefore = await git(loomworkDir, ['rev-parse', 'HEAD']);
    const lw1Before = await fs.readFile(path.join(loomworkDir, 'tickets', 'LW-0001.md'), 'utf8');

    const { stdout } = await runLw(['migrate', '--dry-run'], repoDir);
    expect(stdout).toMatch(/dry-run/i);
    expect(stdout).toContain('0002-english-states');

    expect(await git(loomworkDir, ['rev-parse', 'HEAD'])).toBe(headBefore);
    expect(await fs.readFile(path.join(loomworkDir, 'tickets', 'LW-0001.md'), 'utf8')).toBe(
      lw1Before,
    );
  });

  it('rewrites states and history to English, marks v1 entries, passes check, and is idempotent', async () => {
    const { repoDir, loomworkDir } = await createLoomworkV1Repo();
    const beforeCommits = (await git(loomworkDir, ['log', '--format=%H'])).split('\n');

    await runLw(['migrate'], repoDir);

    const afterCommits = (await git(loomworkDir, ['log', '--format=%H'])).split('\n');
    expect(afterCommits.length).toBe(beforeCommits.length + 3);

    const migratedConfig = parseYaml(
      await fs.readFile(path.join(loomworkDir, 'loomwork.yaml'), 'utf8'),
    ) as { schemaVersion: number; statuses: Array<{ id: string; column: string }> };
    expect(migratedConfig.schemaVersion).toBe(4);
    expect(migratedConfig.statuses.map((s) => s.id)).toEqual([
      'proposed',
      'backlog',
      'ready',
      'planning',
      'plan-review',
      'in-progress',
      'blocked',
      'in-review',
      'done',
      'discarded',
    ]);

    const ticketFiles = (await fs.readdir(path.join(loomworkDir, 'tickets'))).filter((f) =>
      f.endsWith('.md'),
    );
    expect(ticketFiles.length).toBeGreaterThan(0);

    for (const fileName of ticketFiles) {
      const raw = await fs.readFile(path.join(loomworkDir, 'tickets', fileName), 'utf8');
      const match = /^---\n([\s\S]*?)\n---/.exec(raw);
      expect(match?.[1]).toBeTruthy();
      const fm = parseYaml(match?.[1] ?? '') as {
        status: string;
        history: Array<{ from?: string; to?: string; rules?: string }>;
      };
      expect(ENGLISH_STATES.has(fm.status)).toBe(true);
      for (const entry of fm.history) {
        if (entry.from) expect(ENGLISH_STATES.has(entry.from)).toBe(true);
        if (entry.to) expect(ENGLISH_STATES.has(entry.to)).toBe(true);
        expect(entry.rules).toBe('v1');
      }
    }

    const { stdout: checkOut } = await runLw(['check'], repoDir);
    expect(checkOut).toMatch(/OK:/);

    const headAfterFirst = await git(loomworkDir, ['rev-parse', 'HEAD']);
    const { stdout: secondOut } = await runLw(['migrate'], repoDir);
    expect(secondOut).toMatch(/sin cambios|up to date|actualizado/i);
    expect(await git(loomworkDir, ['rev-parse', 'HEAD'])).toBe(headAfterFirst);
  });

  it('rejects a new ready -> in-progress history entry in check, but accepts it when marked rules: v1', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-check-rules-'));
    tempRoots.push(dir);
    await fs.mkdir(path.join(dir, 'tickets'), { recursive: true });
    const config = buildBacklogConfig({ name: 'loomwork', prefix: 'LW', areas: ['core'] });
    await fs.writeFile(path.join(dir, 'loomwork.yaml'), serializeBacklogConfig(config), 'utf8');
    await fs.writeFile(path.join(dir, 'next-id'), '2\n', 'utf8');

    const baseHistory = [
      {
        at: '2026-12-03T10:00:00.000Z',
        by: 'orchestrator' as const,
        action: 'create' as const,
        to: 'backlog' as const,
      },
      {
        at: '2026-12-03T10:01:00.000Z',
        by: 'orchestrator' as const,
        action: 'move' as const,
        from: 'backlog' as const,
        to: 'ready' as const,
      },
    ];

    const emptySections = { spec: '', plan: '', log: '', report: '' };
    const unversionedTicket: Ticket = {
      frontmatter: {
        id: 'LW-0001',
        title: 'Bypass planning',
        type: 'feature',
        phase: 0,
        area: ['core'],
        role: 'builder',
        size: 'M',
        priority: 'media',
        status: 'in-progress',
        deps: [],
        parent: null,
        assignee: null,
        branch: null,
        pr: null,
        github: null,
        created: { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator' },
        history: [
          ...baseHistory,
          {
            at: '2026-12-03T10:02:00.000Z',
            by: 'worker:builder',
            action: 'move',
            from: 'ready',
            to: 'in-progress',
          },
        ],
      },
      sections: emptySections,
      body: serializeTicketSections(emptySections),
    };

    await fs.writeFile(
      path.join(dir, 'tickets', 'LW-0001.md'),
      serializeTicket(unversionedTicket),
      'utf8',
    );
    const rejected = await runBacklogCheck(dir);
    expect(rejected.ok).toBe(false);
    expect(rejected.issues.some((i) => i.code === 'INVALID_HISTORY')).toBe(true);

    const legacyTicket: Ticket = {
      ...unversionedTicket,
      frontmatter: {
        ...unversionedTicket.frontmatter,
        history: [
          ...baseHistory,
          {
            at: '2026-12-03T10:02:00.000Z',
            by: 'worker:builder',
            action: 'move',
            from: 'ready',
            to: 'in-progress',
            rules: 'v1',
          },
        ],
      },
    };
    await fs.writeFile(
      path.join(dir, 'tickets', 'LW-0001.md'),
      serializeTicket(legacyTicket),
      'utf8',
    );
    const accepted = await runBacklogCheck(dir);
    expect(accepted.ok).toBe(true);
    expect(accepted.issues).toEqual([]);
  });
});
