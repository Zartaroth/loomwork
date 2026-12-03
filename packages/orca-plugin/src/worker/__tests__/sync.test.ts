import { describe, expect, it, vi } from 'vitest';
import { triggerDetachedBacklogSync, type SpawnDetachedFn } from '../sync.ts';

describe('triggerDetachedBacklogSync', () => {
  it('no hace nada si BACKLOG_DISABLE_SYNC=1 o falta repoRootDir', () => {
    const spawnFn = vi.fn<SpawnDetachedFn>();

    expect(
      triggerDetachedBacklogSync({
        repoRootDir: '/tmp/repo',
        env: { BACKLOG_DISABLE_SYNC: '1' },
        spawnFn,
      }),
    ).toBe(false);

    expect(
      triggerDetachedBacklogSync({
        repoRootDir: null,
        env: {},
        spawnFn,
      }),
    ).toBe(false);

    expect(spawnFn).not.toHaveBeenCalled();
  });

  it('lanza pnpm backlog sync --quiet de forma desacoplada y sin variables de agente', () => {
    const unref = vi.fn();
    const spawnFn = vi.fn<SpawnDetachedFn>(() => ({ unref }));

    const launched = triggerDetachedBacklogSync({
      repoRootDir: '/tmp/fivold',
      env: {
        PATH: '/usr/bin',
        ORCA_AGENT_SESSION_ID: 'sess_1',
        ORCA_TERMINAL_HANDLE: 'structworker_1',
      },
      spawnFn,
    });

    expect(launched).toBe(true);
    expect(spawnFn).toHaveBeenCalledTimes(1);
    const [cmd, args, opts] = spawnFn.mock.calls[0]!;
    expect(cmd).toBe('pnpm');
    expect(args).toEqual(['backlog', 'sync', '--quiet']);
    expect(opts.cwd).toBe('/tmp/fivold');
    expect(opts.detached).toBe(true);
    expect(opts.stdio).toBe('ignore');
    expect(opts.env?.ORCA_AGENT_SESSION_ID).toBeUndefined();
    expect(opts.env?.ORCA_TERMINAL_HANDLE).toBeUndefined();
    expect(unref).toHaveBeenCalledTimes(1);
  });
});
