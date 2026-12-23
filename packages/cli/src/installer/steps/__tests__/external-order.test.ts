import { describe, expect, it } from 'vitest';
import { makeFakeMachine } from '../../__tests__/fake-tools.ts';
import { scriptedPort } from '../../__tests__/scripted-port.ts';
import { modelArgument, pickRunner } from '../../orca/index.ts';
import { runInstaller } from '../index.ts';

describe('AC1: nothing external happens before the write succeeds', () => {
  it('AC1: a failing write leaves Orca and gh untouched and says so', async () => {
    const machine = makeFakeMachine({ ghScopes: "'repo'" });
    const counts = { packaged: 0, refresh: 0, init: 0 };
    const out: string[] = [];
    const state = await runInstaller({
      detectEnv: machine.env,
      flags: { name: 'demo', tools: ['claude'] },
      io: {
        prompts: scriptedPort({ 'github.refresh': true }),
        out: (line) => out.push(line),
        backlog: {
          init: async () => {
            throw new Error('author identity unknown');
          },
        },
        orca: {
          packagePlugin: ({ outDir }) => {
            counts.packaged += 1;
            return { id: 'loomwork', version: '1', outDir, capabilities: [] };
          },
        },
        github: {
          refreshScope: async () => {
            counts.refresh += 1;
            return true;
          },
          syncInit: async () => {
            counts.init += 1;
            throw new Error('must not run');
          },
        },
      },
      nodeRange: '>=22',
    });
    expect(state.stopped?.reason).toContain('author identity unknown');
    expect(state.stopped?.reason).toContain('Nothing outside the repository was changed');
    expect(state.completed).not.toContain('external-setup');
    expect(counts).toEqual({ packaged: 0, refresh: 0, init: 0 });
    const orcaVerbs = machine.orcaCalls().map((call) => call.args[0]);
    expect(orcaVerbs).toEqual(['status']);
    expect(
      machine.ghCalls().every((call) => call.args[0] === 'auth' && call.args[1] === 'status'),
    ).toBe(true);
  });
});

describe('AC2: the runner effort', () => {
  it('AC2: passes the roster runner model and effort in the extra agent args', () => {
    const runner = pickRunner(
      { runner: { tool: 'claude', model: 'claude-haiku-5-5', effort: 'low' } },
      ['claude'],
    );
    expect(modelArgument(runner!)).toBe('--extra-agent-args=--model claude-haiku-5-5 --effort low');
    expect(modelArgument({ tool: 'claude' })).toBeNull();
  });
});
