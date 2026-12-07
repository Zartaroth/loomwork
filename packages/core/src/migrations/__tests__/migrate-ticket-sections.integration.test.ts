import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

const execFileAsync = promisify(execFile);

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const LW_SCRIPT = path.join(ROOT_DIR, 'scripts/lw.mjs');
const LOOMWORK_V2_FIXTURE_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../core/__tests__/fixtures/loomwork-v2-backlog',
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

async function createLoomworkV2Repo(): Promise<{ repoDir: string; loomworkDir: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-migrate-v3-'));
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
  await fs.cp(LOOMWORK_V2_FIXTURE_DIR, loomworkDir, { recursive: true });
  await git(loomworkDir, ['add', '-A']);
  await git(loomworkDir, ['commit', '-m', 'chore(backlog): seed v2 fixture']);

  return { repoDir, loomworkDir };
}

describe('AC4: migration 0003-ticket-sections on v2 backlog fixture with comments', () => {
  it('supports --dry-run without modifying files or git history', async () => {
    const { repoDir, loomworkDir } = await createLoomworkV2Repo();
    const headBefore = await git(loomworkDir, ['rev-parse', 'HEAD']);
    const lw1Before = await fs.readFile(path.join(loomworkDir, 'tickets', 'LW-0001.md'), 'utf8');

    const { stdout } = await runLw(['migrate', '--dry-run'], repoDir);
    expect(stdout).toMatch(/dry-run/i);
    expect(stdout).toContain('0003-ticket-sections');

    expect(await git(loomworkDir, ['rev-parse', 'HEAD'])).toBe(headBefore);
    expect(await fs.readFile(path.join(loomworkDir, 'tickets', 'LW-0001.md'), 'utf8')).toBe(
      lw1Before,
    );
  });

  it('migrates v2 tickets and legacy-body tickets, moves comments to Log, drops comments field, bumps schemaVersion to 3, passes check, and is idempotent', async () => {
    const { repoDir, loomworkDir } = await createLoomworkV2Repo();

    // Add a legacy-body v2 ticket with comments to verify body wrapping + comment migration together.
    const legacyTicketPath = path.join(loomworkDir, 'tickets', 'LW-0028.md');
    await fs.writeFile(
      legacyTicketPath,
      [
        '---',
        'id: LW-0028',
        'title: Legacy free-body v2 ticket',
        'type: chore',
        'phase: 1',
        'area:',
        '  - core',
        'agent: agy',
        'size: S',
        'priority: media',
        'status: backlog',
        'deps: []',
        'parent: null',
        'assignee: null',
        'branch: null',
        'pr: null',
        'github: null',
        'created:',
        '  at: 2026-12-07T03:00:00.000Z',
        '  by: opus',
        'history:',
        '  - at: 2026-12-07T03:00:00.000Z',
        '    by: opus',
        '    action: create',
        '    to: backlog',
        'comments:',
        '  - at: 2026-12-07T03:10:00.000Z',
        '    by: opus',
        '    text: "Legacy ticket comment."',
        '---',
        '',
        '## Objective',
        '',
        'Free-form legacy v2 spec.',
        '',
      ].join('\n'),
      'utf8',
    );
    await fs.writeFile(path.join(loomworkDir, 'next-id'), '29\n', 'utf8');
    await git(loomworkDir, ['add', '-A']);
    await git(loomworkDir, ['commit', '-m', 'chore(backlog): add legacy v2 ticket LW-0028']);

    const beforeCommits = (await git(loomworkDir, ['log', '--format=%H'])).split('\n');

    await runLw(['migrate'], repoDir);

    const afterCommits = (await git(loomworkDir, ['log', '--format=%H'])).split('\n');
    expect(afterCommits.length).toBe(beforeCommits.length + 2);

    const migratedConfig = parseYaml(
      await fs.readFile(path.join(loomworkDir, 'loomwork.yaml'), 'utf8'),
    ) as { schemaVersion: number };
    expect(migratedConfig.schemaVersion).toBe(4);

    const ticketFiles = (await fs.readdir(path.join(loomworkDir, 'tickets'))).filter((f) =>
      f.endsWith('.md'),
    );
    expect(ticketFiles.length).toBe(28);

    for (const fileName of ticketFiles) {
      const raw = await fs.readFile(path.join(loomworkDir, 'tickets', fileName), 'utf8');
      const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
      expect(match?.[1], fileName).toBeTruthy();
      const fm = parseYaml(match?.[1] ?? '') as Record<string, unknown>;
      expect('comments' in fm, `${fileName} should drop comments field`).toBe(false);

      const body = match?.[2] ?? '';
      expect(body, fileName).toContain('## Spec');
      expect(body, fileName).toContain('## Plan');
      expect(body, fileName).toContain('## Log');
      expect(body, fileName).toContain('## Report');
    }

    const lw1Raw = await fs.readFile(path.join(loomworkDir, 'tickets', 'LW-0001.md'), 'utf8');
    expect(lw1Raw).toContain(
      '- 2026-12-07T01:57:00.000Z · orchestrator · Keep workspace dependencies pinned via workspace:*.',
    );
    expect(lw1Raw).toContain(
      '- 2026-12-07T01:58:00.000Z · worker:builder · Verified bundle:check and pre-push hook.',
    );

    const lw6Raw = await fs.readFile(path.join(loomworkDir, 'tickets', 'LW-0006.md'), 'utf8');
    expect(lw6Raw).toContain(
      '- 2026-12-07T02:10:00.000Z · owner · Confirm epic id format EPIC-NN before starting.',
    );

    const lw28Raw = await fs.readFile(legacyTicketPath, 'utf8');
    expect(lw28Raw).toContain('## Spec\n\n## Objective\n\nFree-form legacy v2 spec.');
    expect(lw28Raw).toContain('- 2026-12-07T03:10:00.000Z · orchestrator · Legacy ticket comment.');

    const { stdout: checkOut } = await runLw(['check'], repoDir);
    expect(checkOut).toMatch(/OK:/);

    const headAfterFirst = await git(loomworkDir, ['rev-parse', 'HEAD']);
    const { stdout: secondOut } = await runLw(['migrate'], repoDir);
    expect(secondOut).toMatch(/sin cambios|up to date|actualizado/i);
    expect(await git(loomworkDir, ['rev-parse', 'HEAD'])).toBe(headAfterFirst);
  });
});
