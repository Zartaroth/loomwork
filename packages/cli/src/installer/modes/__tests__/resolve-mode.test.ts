import { describe, expect, it } from 'vitest';
import { makeDetectEnv, makeTempRoot } from '../../__tests__/helpers.ts';
import { scriptedPort } from '../../__tests__/scripted-port.ts';
import { runInstaller } from '../../steps/index.ts';
import { fakeRunner, makeIo, type RunnerOptions } from './fakes.ts';

async function modeFor(runner: RunnerOptions, flags: Record<string, unknown> = {}) {
  const { run } = fakeRunner(runner);
  const { io } = makeIo(scriptedPort());
  const state = await runInstaller({
    detectEnv: makeDetectEnv({ root: makeTempRoot(), run }),
    flags: { yes: true, name: 'demo', tools: ['claude'], ...flags },
    io,
    nodeRange: '>=22',
  } as Parameters<typeof runInstaller>[0]);
  return state.mode;
}

describe('AC5: --yes without --mode', () => {
  it('AC5: picks adopt when the repository has commits with files', async () => {
    expect(await modeFor({ tree: ['README.md', 'src/a.ts'] })).toBe('adopt');
  });

  it('AC5: picks new when there are no commits', async () => {
    expect(await modeFor({ tree: null })).toBe('new');
  });

  it('AC5: picks new when the only file is .gitignore', async () => {
    expect(await modeFor({ tree: ['.gitignore'] })).toBe('new');
  });

  it('AC5: an explicit --mode wins over the repository', async () => {
    expect(await modeFor({ tree: ['README.md'] }, { mode: 'new' })).toBe('new');
  });

  it('AC5: an unknown mode stops the installer', async () => {
    const { io } = makeIo(scriptedPort());
    const state = await runInstaller({
      detectEnv: makeDetectEnv({ root: makeTempRoot() }),
      flags: { yes: true, mode: 'weird' },
      io,
      nodeRange: '>=22',
    });
    expect(state.stopped?.reason).toContain('weird');
  });
});
