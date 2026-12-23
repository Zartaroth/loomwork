import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLegacyRepo, git, layoutSnapshot, runLw } from './legacy-repo.ts';

const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('AC2: pre-flight checks run before the first change', () => {
  it('AC2: without a git identity `upgrade --yes` fails and changes nothing', async () => {
    const repo = await createLegacyRepo(tempRoots, { withRemote: false });
    await git(repo.repoDir, ['config', '--unset', 'user.name']);
    await git(repo.repoDir, ['config', '--unset', 'user.email']);
    await git(repo.repoDir, ['config', 'user.useConfigOnly', 'true']);
    const before = await layoutSnapshot(repo);

    const result = await runLw(['upgrade', '--yes'], repo.repoDir);

    expect(result.code).not.toBe(0);
    expect(result.out).toMatch(/user\.name/);
    expect(result.out).toMatch(/user\.email/);
    expect(await layoutSnapshot(repo)).toBe(before);
    expect(await git(repo.repoDir, ['branch', '--list', 'backlog'])).toContain('backlog');
    expect(await git(repo.repoDir, ['branch', '--list', 'loomwork'])).toBe('');
  });

  it('AC2: the GIT_* variables count as an identity', async () => {
    const repo = await createLegacyRepo(tempRoots, { withRemote: false });
    await git(repo.repoDir, ['config', '--unset', 'user.name']);
    await git(repo.repoDir, ['config', '--unset', 'user.email']);
    await git(repo.repoDir, ['config', 'user.useConfigOnly', 'true']);

    const result = await runLw(['upgrade', '--yes'], repo.repoDir, {
      GIT_AUTHOR_NAME: 'Env User',
      GIT_AUTHOR_EMAIL: 'env@loomwork.local',
      GIT_COMMITTER_NAME: 'Env User',
      GIT_COMMITTER_EMAIL: 'env@loomwork.local',
    });

    expect(result.code, result.out).toBe(0);
    expect(await git(repo.repoDir, ['branch', '--list', 'loomwork'])).toContain('loomwork');
  });

  it('AC2: `upgrade --dry-run` does not need an identity', async () => {
    const repo = await createLegacyRepo(tempRoots, { withRemote: false });
    await git(repo.repoDir, ['config', '--unset', 'user.name']);
    await git(repo.repoDir, ['config', '--unset', 'user.email']);
    await git(repo.repoDir, ['config', 'user.useConfigOnly', 'true']);

    const result = await runLw(['upgrade', '--dry-run'], repo.repoDir);

    expect(result.code, result.out).toBe(0);
  });

  it('AC2: a backlog worktree with uncommitted changes fails and names the fix', async () => {
    const repo = await createLegacyRepo(tempRoots, { withRemote: false });
    await fs.appendFile(path.join(repo.legacyDir, 'backlog.yaml'), '# hand edit\n');
    const before = await layoutSnapshot(repo);

    const result = await runLw(['upgrade', '--yes'], repo.repoDir);

    expect(result.code).not.toBe(0);
    expect(result.out).toMatch(/uncommitted|not clean/i);
    expect(result.out).toMatch(/commit|stash|discard/i);
    expect(await layoutSnapshot(repo)).toBe(before);
  });

  it('AC2: a held backlog lock fails and changes nothing', async () => {
    const repo = await createLegacyRepo(tempRoots, { withRemote: false });
    await fs.writeFile(
      path.join(repo.legacyDir, '.lock'),
      JSON.stringify({
        token: 'other',
        pid: 1,
        owner: 'someone-else',
        acquiredAt: new Date().toISOString(),
        expiresAt: Date.now() + 10 * 60_000,
      }),
    );
    const before = await layoutSnapshot(repo);

    const result = await runLw(['upgrade', '--yes'], repo.repoDir);

    expect(result.code).not.toBe(0);
    expect(result.out).toMatch(/lock/i);
    expect(result.out).toContain('someone-else');
    expect(await layoutSnapshot(repo)).toBe(before);
  });
});
