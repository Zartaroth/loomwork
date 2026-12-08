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
const LOOMWORK_V3_FIXTURE_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../test-support/fixtures/loomwork-v3-backlog',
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
  for (const key of [
    'ORCA_AGENT_SESSION_ID',
    'ORCA_TERMINAL_HANDLE',
    'ORCA_CLI_COMMAND',
    'LOOMWORK_ROLE',
    'LOOMWORK_TIER',
    'VITEST',
  ]) {
    delete env[key];
  }
  return { ...env, ...overrides };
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

async function createLoomworkV3Repo(): Promise<{ repoDir: string; loomworkDir: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-migrate-v4-'));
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
  await fs.cp(LOOMWORK_V3_FIXTURE_DIR, loomworkDir, { recursive: true });
  await git(loomworkDir, ['add', '-A']);
  await git(loomworkDir, ['commit', '-m', 'chore(backlog): seed v3 fixture']);

  return { repoDir, loomworkDir };
}

describe('AC4: migration 0004-generic-roles on Loomwork v3 fixture', () => {
  it('AC4: migration 0004-generic-roles on Loomwork v3 fixture', async () => {
    const { repoDir, loomworkDir } = await createLoomworkV3Repo();

    // Seed an extra v3 ticket covering haiku/titular/agy/opus/sistema in frontmatter and Log,
    // plus an epic to verify epic history and created.by migration.
    const nextIdRaw = await fs.readFile(path.join(loomworkDir, 'next-id'), 'utf8');
    const nextIdNum = Number.parseInt(nextIdRaw.trim(), 10);
    const extraId = `LW-${String(nextIdNum).padStart(4, '0')}`;
    await fs.writeFile(
      path.join(loomworkDir, 'tickets', `${extraId}.md`),
      [
        '---',
        `id: ${extraId}`,
        'epic: EPIC-01',
        'title: Runner and owner actor coverage',
        'type: chore',
        'phase: 1',
        'area:',
        '  - core',
        'agent: haiku',
        'size: S',
        'priority: media',
        'status: done',
        'deps: []',
        'parent: null',
        'assignee: null',
        'branch: null',
        'pr: 99',
        'github: null',
        'created:',
        '  at: 2026-12-07T04:00:00.000Z',
        '  by: haiku',
        'history:',
        '  - at: 2026-12-07T04:00:00.000Z',
        '    by: opus',
        '    action: create',
        '    to: backlog',
        '  - at: 2026-12-07T04:01:00.000Z',
        '    by: opus',
        '    action: move',
        '    from: backlog',
        '    to: ready',
        '  - at: 2026-12-07T04:02:00.000Z',
        '    by: haiku',
        '    action: move',
        '    from: ready',
        '    to: planning',
        '  - at: 2026-12-07T04:03:00.000Z',
        '    by: haiku',
        '    action: move',
        '    from: planning',
        '    to: in-progress',
        '  - at: 2026-12-07T04:04:00.000Z',
        '    by: haiku',
        '    action: move',
        '    from: in-progress',
        '    to: in-review',
        '    pr: 99',
        '  - at: 2026-12-07T04:05:00.000Z',
        '    by: sistema',
        '    action: move',
        '    from: in-review',
        '    to: done',
        '---',
        '',
        '## Spec',
        '',
        'Check haiku/titular/sistema migration.',
        '',
        '## Plan',
        '',
        '- [x] T1 run',
        '',
        '## Log',
        '',
        '- 2026-12-07T04:01:30.000Z · opus · Ready for runner.',
        '- 2026-12-07T04:02:30.000Z · agy · Helper note.',
        '- 2026-12-07T04:03:30.000Z · haiku · Executed mechanical step.',
        '- 2026-12-07T04:04:30.000Z · titular · Approved manually.',
        '- 2026-12-07T04:05:30.000Z · sistema · Merged PR #99.',
        '',
        '## Report',
        '',
        'Done.',
        '',
      ].join('\n'),
      'utf8',
    );
    await fs.writeFile(path.join(loomworkDir, 'next-id'), `${nextIdNum + 1}\n`, 'utf8');

    // Fix created.by === history[0].by in extra ticket? Wait: check validates first.by === created.by!
    // Update created.by to opus on extraId and add a separate titular-owned ticket to test agent: titular.
    const extraRaw = await fs.readFile(path.join(loomworkDir, 'tickets', `${extraId}.md`), 'utf8');
    await fs.writeFile(
      path.join(loomworkDir, 'tickets', `${extraId}.md`),
      extraRaw.replace(
        'created:\n  at: 2026-12-07T04:00:00.000Z\n  by: haiku',
        'created:\n  at: 2026-12-07T04:00:00.000Z\n  by: opus',
      ),
      'utf8',
    );

    const ownerTicketId = `LW-${String(nextIdNum + 1).padStart(4, '0')}`;
    await fs.writeFile(
      path.join(loomworkDir, 'tickets', `${ownerTicketId}.md`),
      [
        '---',
        `id: ${ownerTicketId}`,
        'title: Owner ticket',
        'type: chore',
        'phase: 1',
        'area:',
        '  - core',
        'agent: titular',
        'size: S',
        'priority: baja',
        'status: backlog',
        'deps: []',
        'parent: null',
        'assignee: null',
        'branch: null',
        'pr: null',
        'github: null',
        'created:',
        '  at: 2026-12-07T04:10:00.000Z',
        '  by: titular',
        'history:',
        '  - at: 2026-12-07T04:10:00.000Z',
        '    by: titular',
        '    action: create',
        '    to: backlog',
        '---',
        '',
        '## Spec',
        '',
        'Owner-assigned task.',
        '',
        '## Plan',
        '',
        '## Log',
        '',
        '## Report',
        '',
      ].join('\n'),
      'utf8',
    );
    await fs.writeFile(path.join(loomworkDir, 'next-id'), `${nextIdNum + 2}\n`, 'utf8');

    await fs.mkdir(path.join(loomworkDir, 'epics'), { recursive: true });
    await fs.writeFile(
      path.join(loomworkDir, 'epics', 'EPIC-01.md'),
      [
        '---',
        'id: EPIC-01',
        'title: Generic Core',
        'phase: 1',
        'status: open',
        'created:',
        '  at: 2026-12-07T01:00:00.000Z',
        '  by: opus',
        'history:',
        '  - at: 2026-12-07T01:00:00.000Z',
        '    by: opus',
        '    action: create',
        '    to: open',
        '  - at: 2026-12-07T01:05:00.000Z',
        '    by: titular',
        '    action: edit',
        '---',
        '',
        'Generic core epic.',
        '',
      ].join('\n'),
      'utf8',
    );

    await git(loomworkDir, ['add', '-A']);
    await git(loomworkDir, ['commit', '-m', 'chore(backlog): add haiku, titular and epic cases']);

    // Dry-run leaves repo untouched.
    const headBeforeDry = await git(loomworkDir, ['rev-parse', 'HEAD']);
    const dryRes = await runLw(['migrate', '--dry-run'], repoDir);
    expect(dryRes.stdout).toMatch(/dry-run/i);
    expect(dryRes.stdout).toContain('0004-generic-roles');
    expect(await git(loomworkDir, ['rev-parse', 'HEAD'])).toBe(headBeforeDry);

    // Real migration runs (0004 + 0005 on Spanish fieldIds).
    const commitsBefore = (await git(loomworkDir, ['log', '--format=%H'])).split('\n');
    await runLw(['migrate'], repoDir);
    const commitsAfter = (await git(loomworkDir, ['log', '--format=%H'])).split('\n');
    expect(commitsAfter.length).toBe(commitsBefore.length + 2);

    // Config migrated to schemaVersion 4 without fields.agents and with generic role keys.
    const migratedConfig = parseYaml(
      await fs.readFile(path.join(loomworkDir, 'loomwork.yaml'), 'utf8'),
    ) as {
      schemaVersion: number;
      fields: Record<string, unknown>;
      roles: Record<string, string>;
    };
    expect(migratedConfig.schemaVersion).toBe(4);
    expect(migratedConfig.fields.agents).toBeUndefined();
    expect(Object.keys(migratedConfig.roles).sort()).toEqual([
      'orchestrator',
      'owner',
      'system',
      'worker',
    ]);

    // Tickets mapped: agent -> role, actors mapped.
    const lw6Raw = await fs.readFile(path.join(loomworkDir, 'tickets/LW-0006.md'), 'utf8');
    expect(lw6Raw).toContain('role: builder');
    expect(lw6Raw).not.toContain('\nagent:');
    expect(lw6Raw).toContain('by: orchestrator');
    expect(lw6Raw).toContain('by: owner');
    expect(lw6Raw).toContain('by: system');
    expect(lw6Raw).toContain('· owner ·');

    const lw26Raw = await fs.readFile(path.join(loomworkDir, 'tickets/LW-0026.md'), 'utf8');
    expect(lw26Raw).toContain('role: solver');
    expect(lw26Raw).toContain('by: worker:solver');
    expect(lw26Raw).toContain('· worker:solver ·');

    const lw20Raw = await fs.readFile(path.join(loomworkDir, 'tickets/LW-0020.md'), 'utf8');
    expect(lw20Raw).toContain('role: orchestrator');

    const extraMigrated = await fs.readFile(
      path.join(loomworkDir, 'tickets', `${extraId}.md`),
      'utf8',
    );
    expect(extraMigrated).toContain('role: runner');
    expect(extraMigrated).toContain('by: worker:runner');
    expect(extraMigrated).toContain('· orchestrator · Ready for runner.');
    expect(extraMigrated).toContain('· worker:builder · Helper note.');
    expect(extraMigrated).toContain('· worker:runner · Executed mechanical step.');
    expect(extraMigrated).toContain('· owner · Approved manually.');
    expect(extraMigrated).toContain('· system · Merged PR #99.');

    const ownerTicketMigrated = await fs.readFile(
      path.join(loomworkDir, 'tickets', `${ownerTicketId}.md`),
      'utf8',
    );
    expect(ownerTicketMigrated).toContain('role: owner');
    expect(ownerTicketMigrated).toContain('by: owner');

    const epicMigrated = await fs.readFile(path.join(loomworkDir, 'epics/EPIC-01.md'), 'utf8');
    expect(epicMigrated).toContain('by: orchestrator');
    expect(epicMigrated).toContain('by: owner');

    // check passes with zero errors.
    const checkRes = await runLw(['check', '--json'], repoDir);
    const checkJson = JSON.parse(checkRes.stdout) as { ok: boolean; issues: unknown[] };
    expect(checkJson.ok).toBe(true);
    expect(checkJson.issues).toEqual([]);

    // Second run is idempotent and creates no commit.
    const secondRes = await runLw(['migrate'], repoDir);
    expect(secondRes.stdout).toMatch(/No changes|up to date/i);
    const commitsAfterSecond = (await git(loomworkDir, ['log', '--format=%H'])).split('\n');
    expect(commitsAfterSecond.length).toBe(commitsAfter.length);
  });
});
