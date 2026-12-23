import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { isolatedCoreEnv } from '../../test-support/isolated-env.ts';

const execFileAsync = promisify(execFile);

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const LW_SCRIPT = path.join(ROOT_DIR, 'scripts/lw.mjs');
const FIVOLD_FIXTURE_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../test-support/fixtures/fivold-backlog',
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
  // These tests push to a local bare remote, so the default push guard is left out.
  return isolatedCoreEnv(overrides, ['BACKLOG_DISABLE_PUSH']);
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

async function createLegacyFivoldRepo(options: { withRemote: boolean }): Promise<{
  root: string;
  repoDir: string;
  bareDir: string | null;
}> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-migrate-'));
  tempRoots.push(root);

  const repoDir = path.join(root, 'repo');
  let bareDir: string | null = null;

  if (options.withRemote) {
    bareDir = path.join(root, 'origin.git');
    await git(root, ['init', '--bare', bareDir]);
    await git(root, ['clone', bareDir, repoDir]);
  } else {
    await fs.mkdir(repoDir);
    await git(repoDir, ['init', '-b', 'develop']);
  }

  await git(repoDir, ['config', 'user.name', 'Test User']);
  await git(repoDir, ['config', 'user.email', 'test@fivold.local']);
  if (options.withRemote) {
    await git(repoDir, ['checkout', '-b', 'develop']);
  }
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Fivold\n', 'utf8');
  await git(repoDir, ['add', 'README.md']);
  await git(repoDir, ['commit', '-m', 'chore: init repo']);
  if (options.withRemote) {
    await git(repoDir, ['push', '-u', 'origin', 'develop']);
  }

  const legacyDir = path.join(repoDir, '.backlog');
  await git(repoDir, ['worktree', 'add', '--orphan', '-b', 'backlog', legacyDir]);
  await fs.mkdir(path.join(legacyDir, 'tickets'), { recursive: true });
  await fs.copyFile(
    path.join(FIVOLD_FIXTURE_DIR, 'backlog.yaml'),
    path.join(legacyDir, 'backlog.yaml'),
  );
  await fs.copyFile(path.join(FIVOLD_FIXTURE_DIR, 'next-id'), path.join(legacyDir, 'next-id'));
  await fs.copyFile(
    path.join(FIVOLD_FIXTURE_DIR, 'tickets', 'FIV-0001.md'),
    path.join(legacyDir, 'tickets', 'FIV-0001.md'),
  );
  await git(legacyDir, ['add', 'backlog.yaml', 'next-id', 'tickets/FIV-0001.md']);
  await git(legacyDir, ['commit', '-m', 'chore(backlog): seed FIV-0001']);

  await fs.copyFile(
    path.join(FIVOLD_FIXTURE_DIR, 'tickets', 'FIV-0002.md'),
    path.join(legacyDir, 'tickets', 'FIV-0002.md'),
  );
  await git(legacyDir, ['add', 'tickets/FIV-0002.md']);
  await git(legacyDir, ['commit', '-m', 'chore(backlog): add FIV-0002']);

  if (options.withRemote) {
    await git(legacyDir, ['push', '-u', 'origin', 'backlog']);
  }

  return { root, repoDir, bareDir };
}

describe('AC2 & AC3: migrate from legacy .backlog/ storage to .loomwork/', () => {
  it('AC2: migrate --dry-run prints the plan and diff without changing git or files', async () => {
    const { repoDir, bareDir } = await createLegacyFivoldRepo({ withRemote: true });
    const legacyDir = path.join(repoDir, '.backlog');
    const beforeCommits = await git(legacyDir, ['log', '--format=%H:%s']);

    const { stdout } = await runLw(['migrate', '--dry-run', '--language', 'es'], repoDir);

    expect(stdout).toMatch(/dry-run/i);
    expect(stdout).toContain('backlog');
    expect(stdout).toContain('loomwork');
    expect(stdout).toContain('loomwork.yaml');
    expect(stdout).toContain('roster');

    expect(existsSync(path.join(legacyDir, 'backlog.yaml'))).toBe(true);
    expect(existsSync(path.join(repoDir, '.loomwork'))).toBe(false);
    expect(await git(repoDir, ['branch', '--list', 'backlog'])).toContain('backlog');
    expect(await git(repoDir, ['branch', '--list', 'loomwork'])).toBe('');
    expect(await git(legacyDir, ['log', '--format=%H:%s'])).toBe(beforeCommits);
    if (bareDir) {
      expect(await git(bareDir, ['branch', '--list', 'backlog'])).toContain('backlog');
      expect(await git(bareDir, ['branch', '--list', 'loomwork'])).toBe('');
    }
  });

  it('AC3: migrate preserves history, converts config with roster, pushes loomwork, deletes remote backlog, passes check, and is idempotent', async () => {
    const { repoDir, bareDir } = await createLegacyFivoldRepo({ withRemote: true });
    const legacyDir = path.join(repoDir, '.backlog');
    const beforeCommits = (await git(legacyDir, ['log', '--format=%H:%s'])).split('\n');

    await runLw(['migrate', '--language', 'es', '--delete-legacy-remote'], repoDir);

    expect(existsSync(legacyDir)).toBe(false);
    const loomworkDir = path.join(repoDir, '.loomwork');
    expect(existsSync(path.join(loomworkDir, 'loomwork.yaml'))).toBe(true);
    expect(existsSync(path.join(loomworkDir, 'backlog.yaml'))).toBe(false);
    expect(existsSync(path.join(loomworkDir, 'tickets', 'FIV-0001.md'))).toBe(true);
    expect(existsSync(path.join(loomworkDir, 'tickets', 'FIV-0002.md'))).toBe(true);

    expect(await git(repoDir, ['branch', '--list', 'backlog'])).toBe('');
    expect(await git(repoDir, ['branch', '--list', 'loomwork'])).toContain('loomwork');

    const afterCommits = (await git(loomworkDir, ['log', '--format=%H:%s'])).split('\n');
    expect(afterCommits.length).toBe(beforeCommits.length + 5);
    expect(afterCommits.slice(5)).toEqual(beforeCommits);

    if (bareDir) {
      expect(await git(bareDir, ['branch', '--list', 'loomwork'])).toContain('loomwork');
      expect(await git(bareDir, ['branch', '--list', 'backlog'])).toBe('');
    }

    const migratedYaml = parseYaml(
      await fs.readFile(path.join(loomworkDir, 'loomwork.yaml'), 'utf8'),
    ) as Record<string, unknown>;
    expect(migratedYaml.schemaVersion).toBe(4);
    expect(migratedYaml.version).toBeUndefined();
    expect((migratedYaml.project as Record<string, unknown>).language).toBe('es');
    expect((migratedYaml.project as Record<string, unknown>).ticketPrefix).toBe('FIV');
    expect((migratedYaml.github as Record<string, unknown>).projectId).toBe('PVT_kwHOApFR_M4Bufsi');
    expect(migratedYaml.roster).toMatchObject({
      orchestrator: { tool: 'claude' },
      builder: { tool: 'antigravity' },
      solver: { tool: 'claude' },
      runner: { tool: 'claude' },
    });

    const { stdout: checkOut } = await runLw(['check'], repoDir);
    expect(checkOut).toMatch(/OK:/);

    const headAfterFirstMigrate = await git(loomworkDir, ['rev-parse', 'HEAD']);
    const { stdout: secondOut } = await runLw(['migrate'], repoDir);
    expect(secondOut).toMatch(/sin cambios|up to date|actualizado/i);
    expect(await git(loomworkDir, ['rev-parse', 'HEAD'])).toBe(headAfterFirstMigrate);
  });

  it('skips remote push and remote deletion without failing when origin is missing or push is disabled', async () => {
    const noOrigin = await createLegacyFivoldRepo({ withRemote: false });
    const { stdout: noOriginOut } = await runLw(['migrate'], noOrigin.repoDir);
    expect(noOriginOut).toMatch(/sin remoto origin|no origin/i);
    expect(existsSync(path.join(noOrigin.repoDir, '.loomwork', 'loomwork.yaml'))).toBe(true);
    expect(await git(noOrigin.repoDir, ['branch', '--list', 'loomwork'])).toContain('loomwork');

    const withRemote = await createLegacyFivoldRepo({ withRemote: true });
    const { stdout: disabledOut } = await runLw(['migrate'], withRemote.repoDir, {
      BACKLOG_DISABLE_PUSH: '1',
    });
    expect(disabledOut).toMatch(/push desactivado|push disabled/i);
    expect(existsSync(path.join(withRemote.repoDir, '.loomwork', 'loomwork.yaml'))).toBe(true);
    if (withRemote.bareDir) {
      expect(await git(withRemote.bareDir, ['branch', '--list', 'backlog'])).toContain('backlog');
      expect(await git(withRemote.bareDir, ['branch', '--list', 'loomwork'])).toBe('');
    }
  });
});

describe('AC4: core refuses writes to a backlog with an older schemaVersion', () => {
  it('fails write commands with a message pointing to migrate when schemaVersion is older', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-old-schema-'));
    tempRoots.push(root);
    const repoDir = path.join(root, 'repo');
    await fs.mkdir(repoDir);
    await git(repoDir, ['init', '-b', 'develop']);
    await git(repoDir, ['config', 'user.name', 'Test User']);
    await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
    await fs.writeFile(path.join(repoDir, 'README.md'), '# Repo\n', 'utf8');
    await git(repoDir, ['add', 'README.md']);
    await git(repoDir, ['commit', '-m', 'chore: init']);

    await runLw(['init', '--prefix', 'LW'], repoDir, { BACKLOG_DISABLE_PUSH: '1' });
    await runLw(['create', '--title', 'Existing', '--type', 'feature'], repoDir, {
      BACKLOG_DISABLE_PUSH: '1',
    });

    const configPath = path.join(repoDir, '.loomwork', 'loomwork.yaml');
    const parsed = parseYaml(await fs.readFile(configPath, 'utf8')) as Record<string, unknown>;
    parsed.schemaVersion = 0;
    await fs.writeFile(configPath, stringifyYaml(parsed), 'utf8');

    for (const args of [
      ['create', '--title', 'New', '--type', 'feature'],
      ['edit', 'LW-0001', '--title', 'Updated'],
      ['move', 'LW-0001', 'ready'],
      ['comment', 'LW-0001', '--text', 'hello'],
    ]) {
      let failedMessage = '';
      try {
        await runLw(args, repoDir, { BACKLOG_DISABLE_PUSH: '1' });
      } catch (error) {
        const err = error as { stderr?: string; stdout?: string; message?: string };
        failedMessage = `${err.stderr ?? ''}\n${err.stdout ?? ''}\n${err.message ?? ''}`;
      }
      expect(failedMessage, `Expected failure for ${args.join(' ')}`).toMatch(/migrate/i);
    }
  });

  it('fails write commands pointing to migrate when legacy .backlog/ exists unmigrated', async () => {
    const { repoDir } = await createLegacyFivoldRepo({ withRemote: false });

    let failedMessage = '';
    try {
      await runLw(['create', '--title', 'Blocked', '--type', 'feature'], repoDir, {
        BACKLOG_DISABLE_PUSH: '1',
      });
    } catch (error) {
      const err = error as { stderr?: string; stdout?: string; message?: string };
      failedMessage = `${err.stderr ?? ''}\n${err.stdout ?? ''}\n${err.message ?? ''}`;
    }
    expect(failedMessage).toMatch(/migrate/i);
  });
});
