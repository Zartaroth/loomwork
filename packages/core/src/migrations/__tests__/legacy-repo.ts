import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { isolatedCoreEnv } from '../../test-support/isolated-env.ts';

const execFileAsync = promisify(execFile);

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const LW_SCRIPT = path.join(ROOT_DIR, 'scripts/lw.mjs');
const FIVOLD_FIXTURE_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../test-support/fixtures/fivold-backlog',
);

export interface LegacyRepo {
  root: string;
  repoDir: string;
  legacyDir: string;
  bareDir: string | null;
}

export async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

export async function runLw(
  args: string[],
  cwd: string,
  envOverrides: NodeJS.ProcessEnv = {},
  omit: readonly string[] = ['BACKLOG_DISABLE_PUSH'],
): Promise<{ code: number; out: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [LW_SCRIPT, ...args], {
      cwd,
      env: isolatedCoreEnv({ INIT_CWD: cwd, ...envOverrides }, omit),
      encoding: 'utf8',
    });
    return { code: 0, out: `${stdout}${stderr}` };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    return { code: failed.code ?? 1, out: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

/** A repo with the legacy `backlog` branch checked out at `.backlog/` (optionally with a remote). */
export async function createLegacyRepo(
  tempRoots: string[],
  options: { withRemote: boolean },
): Promise<LegacyRepo> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-legacy-'));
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
  for (const file of ['backlog.yaml', 'next-id', 'tickets/FIV-0001.md']) {
    await fs.copyFile(path.join(FIVOLD_FIXTURE_DIR, file), path.join(legacyDir, file));
  }
  await git(legacyDir, ['add', 'backlog.yaml', 'next-id', 'tickets/FIV-0001.md']);
  await git(legacyDir, ['commit', '-m', 'chore(backlog): seed FIV-0001']);
  if (options.withRemote) {
    await git(legacyDir, ['push', '-u', 'origin', 'backlog']);
  }
  return { root, repoDir, legacyDir, bareDir };
}

/** Everything a failed upgrade must leave as it found it: files, refs, worktrees and the index. */
export async function layoutSnapshot(repo: LegacyRepo): Promise<string> {
  const hash = createHash('sha256');
  async function walk(dir: string): Promise<void> {
    const entries = (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else {
        hash.update(`${path.relative(repo.repoDir, full)}\0`);
        hash.update(await fs.readFile(full));
      }
    }
  }
  await walk(repo.repoDir);
  hash.update(await git(repo.repoDir, ['for-each-ref']));
  hash.update(await git(repo.repoDir, ['worktree', 'list', '--porcelain']));
  hash.update(await git(repo.repoDir, ['status', '--porcelain']));
  hash.update(await git(repo.legacyDir, ['status', '--porcelain']));
  hash.update(await git(repo.legacyDir, ['diff', '--cached', '--stat']));
  return hash.digest('hex');
}
