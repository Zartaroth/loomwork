import { describe, expect, it, vi } from 'vitest';
import { isBackgroundSyncDisabled, triggerBackgroundSync } from '../auto-sync.ts';

describe('auto-sync en segundo plano', () => {
  it('auto-sync respeta BACKLOG_DISABLE_SYNC y lanza sync --quiet desacoplado cuando está habilitado', () => {
    expect(isBackgroundSyncDisabled({ BACKLOG_DISABLE_SYNC: '1' })).toBe(true);
    expect(isBackgroundSyncDisabled({ BACKLOG_DISABLE_SYNC: 'true' })).toBe(true);
    expect(isBackgroundSyncDisabled({ VITEST: 'true' })).toBe(true);
    expect(isBackgroundSyncDisabled({})).toBe(false);

    const unref = vi.fn();
    const spawnImpl = vi.fn(() => ({ unref }));

    expect(
      triggerBackgroundSync({
        cwd: '/tmp/repo',
        env: { BACKLOG_DISABLE_SYNC: '1' },
        spawnImpl,
      }),
    ).toBe(false);
    expect(spawnImpl).not.toHaveBeenCalled();

    expect(
      triggerBackgroundSync({
        cwd: '/tmp/repo',
        env: {},
        spawnImpl,
        entryPath: '/tmp/repo/packages/cli/dist/loomwork.mjs',
      }),
    ).toBe(true);
    expect(spawnImpl).toHaveBeenCalledWith(
      process.execPath,
      expect.arrayContaining(['/tmp/repo/packages/cli/dist/loomwork.mjs', 'sync', '--quiet']),
      expect.objectContaining({ cwd: '/tmp/repo', detached: true, stdio: 'ignore' }),
    );
    expect(unref).toHaveBeenCalledTimes(1);
  });
});
