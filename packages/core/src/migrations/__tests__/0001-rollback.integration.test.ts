import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLegacyRepo, git, layoutSnapshot, runLw } from './legacy-repo.ts';

const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('AC3: migration 0001 is atomic', () => {
  it('AC3: a commit that fails after the rename restores the legacy layout', async () => {
    const repo = await createLegacyRepo(tempRoots, { withRemote: false });
    const hook = path.join(repo.repoDir, '.git', 'hooks', 'pre-commit');
    await fs.writeFile(hook, '#!/bin/sh\necho "hook says no" >&2\nexit 1\n', { mode: 0o755 });
    const before = await layoutSnapshot(repo);
    const headBefore = await git(repo.legacyDir, ['rev-parse', 'HEAD']);

    const result = await runLw(['upgrade', '--yes'], repo.repoDir);

    expect(result.code).not.toBe(0);
    expect(result.out).toContain('hook says no');
    expect(await git(repo.repoDir, ['branch', '--list', 'backlog'])).toContain('backlog');
    expect(await git(repo.repoDir, ['branch', '--list', 'loomwork'])).toBe('');
    expect(existsSync(path.join(repo.repoDir, '.loomwork'))).toBe(false);
    expect(existsSync(path.join(repo.legacyDir, 'backlog.yaml'))).toBe(true);
    expect(await git(repo.legacyDir, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('backlog');
    expect(await git(repo.legacyDir, ['rev-parse', 'HEAD'])).toBe(headBefore);
    expect(await git(repo.legacyDir, ['status', '--porcelain'])).toBe('');
    expect(await git(repo.legacyDir, ['diff', '--cached', '--name-only'])).toBe('');
    expect(await layoutSnapshot(repo)).toBe(before);
  });

  it('AC3: after the failure is fixed the same upgrade succeeds', async () => {
    const repo = await createLegacyRepo(tempRoots, { withRemote: false });
    const hook = path.join(repo.repoDir, '.git', 'hooks', 'pre-commit');
    await fs.writeFile(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    const failed = await runLw(['upgrade', '--yes'], repo.repoDir);
    expect(failed.code).not.toBe(0);

    await fs.rm(hook);
    const retried = await runLw(['upgrade', '--yes'], repo.repoDir);

    expect(retried.code, retried.out).toBe(0);
    expect(await git(repo.repoDir, ['branch', '--list', 'loomwork'])).toContain('loomwork');
    expect(existsSync(path.join(repo.repoDir, '.loomwork', 'loomwork.yaml'))).toBe(true);
  });
});
