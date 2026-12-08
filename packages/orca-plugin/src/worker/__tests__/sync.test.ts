import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { triggerDetachedBacklogSync, type SpawnDetachedFn } from '../sync.ts';

const tempDirs: string[] = [];

function createExecutable(filePath: string): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, '#!/bin/sh\nexit 0\n', 'utf8');
  chmodSync(filePath, 0o755);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('AC4: triggerDetachedBacklogSync', () => {
  it('AC4: prefers <repo>/node_modules/.bin/loomwork, falls back to PATH, skips and logs once when missing, and honours LOOMWORK_DISABLE_SYNC=1', () => {
    const repoWithLocalBin = mkdtempSync(path.join(os.tmpdir(), 'lw-sync-local-'));
    const repoPathOnly = mkdtempSync(path.join(os.tmpdir(), 'lw-sync-path-'));
    const repoMissingCli = mkdtempSync(path.join(os.tmpdir(), 'lw-sync-missing-'));
    const pathBinDir = mkdtempSync(path.join(os.tmpdir(), 'lw-sync-bin-'));
    const emptyBinDir = mkdtempSync(path.join(os.tmpdir(), 'lw-sync-empty-bin-'));
    tempDirs.push(repoWithLocalBin, repoPathOnly, repoMissingCli, pathBinDir, emptyBinDir);

    const localBin = path.join(repoWithLocalBin, 'node_modules', '.bin', 'loomwork');
    const pathBin = path.join(pathBinDir, 'loomwork');
    createExecutable(localBin);
    createExecutable(pathBin);

    const unref = vi.fn();
    const spawnFn = vi.fn<SpawnDetachedFn>(() => ({ unref }));
    const log = vi.fn<(message: string) => void>();

    expect(
      triggerDetachedBacklogSync({
        repoRootDir: repoWithLocalBin,
        env: { LOOMWORK_DISABLE_SYNC: '1', PATH: pathBinDir },
        spawnFn,
        log,
      }),
    ).toBe(false);
    expect(
      triggerDetachedBacklogSync({
        repoRootDir: null,
        env: { PATH: pathBinDir },
        spawnFn,
        log,
      }),
    ).toBe(false);
    expect(spawnFn).not.toHaveBeenCalled();

    const launchedLocal = triggerDetachedBacklogSync({
      repoRootDir: repoWithLocalBin,
      env: {
        PATH: pathBinDir,
        ORCA_AGENT_SESSION_ID: 'sess_1',
        ORCA_TERMINAL_HANDLE: 'structworker_1',
      },
      spawnFn,
      log,
    });
    expect(launchedLocal).toBe(true);
    expect(spawnFn).toHaveBeenCalledTimes(1);
    const [localCmd, localArgs, localOpts] = spawnFn.mock.calls[0]!;
    expect(localCmd).toBe(localBin);
    expect(localArgs).toEqual(['sync', '--quiet']);
    expect(localOpts.cwd).toBe(repoWithLocalBin);
    expect(localOpts.detached).toBe(true);
    expect(localOpts.stdio).toBe('ignore');
    expect(localOpts.env?.ORCA_AGENT_SESSION_ID).toBeUndefined();
    expect(localOpts.env?.ORCA_TERMINAL_HANDLE).toBeUndefined();
    expect(unref).toHaveBeenCalledTimes(1);

    const launchedPath = triggerDetachedBacklogSync({
      repoRootDir: repoPathOnly,
      env: { PATH: pathBinDir },
      spawnFn,
      log,
    });
    expect(launchedPath).toBe(true);
    expect(spawnFn).toHaveBeenCalledTimes(2);
    const [pathCmd, pathArgs] = spawnFn.mock.calls[1]!;
    expect(pathCmd).toBe(pathBin);
    expect(pathArgs).toEqual(['sync', '--quiet']);

    expect(
      triggerDetachedBacklogSync({
        repoRootDir: repoMissingCli,
        env: { PATH: emptyBinDir },
        spawnFn,
        log,
      }),
    ).toBe(false);
    expect(
      triggerDetachedBacklogSync({
        repoRootDir: repoMissingCli,
        env: { PATH: emptyBinDir },
        spawnFn,
        log,
      }),
    ).toBe(false);
    expect(spawnFn).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(1);
  });
});
