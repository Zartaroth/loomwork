import { describe, expect, it } from 'vitest';
import { NOT_A_GIT_REPO, makeDetectEnv } from '../../__tests__/helpers.ts';
import { runChecks } from '../index.ts';

describe('AC4: welcome checks', () => {
  it('AC4: a missing git repository is a failing required check with a hint', async () => {
    const env = makeDetectEnv({ run: () => NOT_A_GIT_REPO });
    const checks = await runChecks(env, { nodeRange: '>=22' });
    const git = checks.find((check) => check.id === 'git');
    expect(git).toMatchObject({ ok: false, required: true });
    expect(git?.hint).toContain('git init');
  });

  it('AC4: Node below engines.node fails, and a missing gh is only a warning', async () => {
    const env = makeDetectEnv({ nodeVersion: 'v20.11.0' });
    const checks = await runChecks(env, { nodeRange: '>=22' });
    expect(checks.find((check) => check.id === 'node')).toMatchObject({
      ok: false,
      required: true,
    });
    expect(checks.find((check) => check.id === 'gh')).toMatchObject({ ok: false, required: false });
    const fine = await runChecks(makeDetectEnv({ nodeVersion: 'v22.0.0' }), { nodeRange: '>=22' });
    expect(fine.find((check) => check.id === 'node')?.ok).toBe(true);
  });
});
