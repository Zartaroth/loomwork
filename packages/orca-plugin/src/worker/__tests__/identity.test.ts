import { describe, expect, it } from 'vitest';
import { buildSanitizedPluginEnv, createTitularBacklogService, TITULAR_ACTOR } from '../identity.ts';

describe('worker identity (titular)', () => {
  it('elimina ORCA_AGENT_SESSION_ID y ORCA_TERMINAL_HANDLE del entorno saneado', () => {
    const sanitized = buildSanitizedPluginEnv({
      PATH: '/usr/bin',
      ORCA_CLI_COMMAND: '/usr/local/bin/orca',
      ORCA_AGENT_SESSION_ID: '361c8b70-0b64-4a17-99c0-228f44b23af7',
      ORCA_TERMINAL_HANDLE: 'structworker_123',
    });

    expect(sanitized.ORCA_AGENT_SESSION_ID).toBeUndefined();
    expect(sanitized.ORCA_TERMINAL_HANDLE).toBeUndefined();
    expect(sanitized.ORCA_CLI_COMMAND).toBe('/usr/local/bin/orca');
  });

  it('resuelve siempre titular aunque el proceso herede variables de worker', async () => {
    const service = createTitularBacklogService({
      env: {
        ...process.env,
        ORCA_AGENT_SESSION_ID: 'fake-worker-session',
        ORCA_TERMINAL_HANDLE: 'structworker_fake',
      },
    });

    const resolved = await service.whoami();
    expect(resolved).toEqual(TITULAR_ACTOR);
    expect(resolved.role).toBe('titular');
    expect(resolved.actor).toBe('titular');
  });
});
