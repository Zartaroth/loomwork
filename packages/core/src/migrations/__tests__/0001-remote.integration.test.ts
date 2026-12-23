import fs from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { createLegacyRepo, git, runLw } from './legacy-repo.ts';

const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('AC4: migration 0001 keeps the legacy remote branch unless told otherwise', () => {
  it('AC4: pushes loomwork and keeps origin/backlog by default', async () => {
    const repo = await createLegacyRepo(tempRoots, { withRemote: true });

    const result = await runLw(['upgrade', '--yes'], repo.repoDir);

    expect(result.code, result.out).toBe(0);
    const bare = repo.bareDir as string;
    expect(await git(bare, ['branch', '--list', 'loomwork'])).toContain('loomwork');
    expect(await git(bare, ['branch', '--list', 'backlog'])).toContain('backlog');
    expect(await git(repo.repoDir, ['branch', '-r', '--list', 'origin/backlog'])).toContain(
      'origin/backlog',
    );
  });

  it('AC4: --delete-legacy-remote deletes origin/backlog after a successful push', async () => {
    const repo = await createLegacyRepo(tempRoots, { withRemote: true });

    const result = await runLw(['upgrade', '--yes', '--delete-legacy-remote'], repo.repoDir);

    expect(result.code, result.out).toBe(0);
    const bare = repo.bareDir as string;
    expect(await git(bare, ['branch', '--list', 'loomwork'])).toContain('loomwork');
    expect(await git(bare, ['branch', '--list', 'backlog'])).toBe('');
  });

  it('AC4: --delete-legacy-remote does not delete anything when the push is disabled', async () => {
    const repo = await createLegacyRepo(tempRoots, { withRemote: true });

    const result = await runLw(
      ['upgrade', '--yes', '--delete-legacy-remote'],
      repo.repoDir,
      { BACKLOG_DISABLE_PUSH: '1' },
      [],
    );

    expect(result.code, result.out).toBe(0);
    expect(await git(repo.bareDir as string, ['branch', '--list', 'backlog'])).toContain('backlog');
  });

  it('AC4: the plan says what happens to origin/backlog', async () => {
    const repo = await createLegacyRepo(tempRoots, { withRemote: true });

    const keep = await runLw(['upgrade', '--dry-run'], repo.repoDir);
    const drop = await runLw(['upgrade', '--dry-run', '--delete-legacy-remote'], repo.repoDir);

    expect(keep.out).toMatch(/keep.*origin\/backlog/i);
    expect(drop.out).toMatch(/delete.*origin\/backlog/i);
  });
});
