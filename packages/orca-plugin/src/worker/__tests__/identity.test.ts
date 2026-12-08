import { describe, expect, it } from 'vitest';
import { buildSanitizedPluginEnv, createOwnerBacklogService, OWNER_ACTOR } from '../identity.ts';

describe('worker identity (owner)', () => {
  it('removes ORCA_AGENT_SESSION_ID, ORCA_TERMINAL_HANDLE and LOOMWORK_ROLE/TIER from the sanitized environment', () => {
    const sanitized = buildSanitizedPluginEnv({
      PATH: '/usr/bin',
      ORCA_CLI_COMMAND: '/usr/local/bin/orca',
      ORCA_AGENT_SESSION_ID: '361c8b70-0b64-4a17-99c0-228f44b23af7',
      ORCA_TERMINAL_HANDLE: 'structworker_123',
      LOOMWORK_ROLE: 'worker',
      LOOMWORK_TIER: 'builder',
    });

    expect(sanitized.ORCA_AGENT_SESSION_ID).toBeUndefined();
    expect(sanitized.ORCA_TERMINAL_HANDLE).toBeUndefined();
    expect(sanitized.LOOMWORK_ROLE).toBeUndefined();
    expect(sanitized.LOOMWORK_TIER).toBeUndefined();
    expect(sanitized.ORCA_CLI_COMMAND).toBe('/usr/local/bin/orca');
  });

  it('always resolves owner even if the process inherits worker variables', async () => {
    const service = createOwnerBacklogService({
      env: {
        ...process.env,
        ORCA_AGENT_SESSION_ID: 'fake-worker-session',
        ORCA_TERMINAL_HANDLE: 'structworker_fake',
        LOOMWORK_ROLE: 'worker',
      },
    });

    const resolved = await service.whoami();
    expect(resolved).toEqual(OWNER_ACTOR);
    expect(resolved.role).toBe('owner');
    expect(resolved.actor).toBe('owner');
  });
});
