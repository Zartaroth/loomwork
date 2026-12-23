import { describe, expect, it } from 'vitest';
import { fakeBacklog } from '../../__tests__/helpers.ts';
import { makeFakeMachine } from '../../__tests__/fake-tools.ts';
import { scriptedPort } from '../../__tests__/scripted-port.ts';
import { runInstaller, type InstallerFlags } from '../../steps/index.ts';

const INIT_RESULT = {
  dryRun: false,
  owner: 'acme',
  repo: 'demo',
  projectTitle: 'demo · Backlog',
  projectNumber: 7,
  projectId: 'PVT_1',
};

async function install(
  machine: ReturnType<typeof makeFakeMachine>,
  flags: InstallerFlags,
  options: { failInit?: boolean; answers?: Record<string, unknown> } = {},
) {
  const out: string[] = [];
  const counts = { refresh: 0, init: 0 };
  const state = await runInstaller({
    detectEnv: machine.env,
    flags: { name: 'demo', tools: ['claude'], ...flags },
    io: {
      prompts: scriptedPort(options.answers),
      out: (line) => out.push(line),
      backlog: fakeBacklog(),
      orca: {
        packagePlugin: ({ outDir }) => ({ id: 'loomwork', version: '1', outDir, capabilities: [] }),
      },
      github: {
        refreshScope: async () => {
          counts.refresh += 1;
          machine.grantScope();
          return true;
        },
        syncInit: async () => {
          counts.init += 1;
          if (options.failInit === true) {
            throw new Error('GraphQL exploded');
          }
          return INIT_RESULT;
        },
      },
    },
    nodeRange: '>=22',
  });
  return { state, counts, text: out.join('\n') };
}

describe('AC3: GitHub Projects', () => {
  it('AC3: offers or prints the scope refresh, runs sync --init, reports the URL and failures, and can be skipped', async () => {
    const noScope = makeFakeMachine({ noOrca: true });
    const printed = await install(noScope, { yes: true });
    expect(printed.text).toContain('gh auth refresh -s project');
    expect(printed.counts).toEqual({ refresh: 0, init: 0 });

    const offered = makeFakeMachine({ noOrca: true });
    const accepted = await install(
      offered,
      { yes: false },
      { answers: { 'github.refresh': true } },
    );
    expect(accepted.counts).toEqual({ refresh: 1, init: 1 });

    const declined = makeFakeMachine({ noOrca: true });
    const refused = await install(
      declined,
      { yes: false },
      { answers: { 'github.refresh': false } },
    );
    expect(refused.counts).toEqual({ refresh: 0, init: 0 });
    expect(refused.text).toContain('gh auth refresh -s project');

    const scoped = makeFakeMachine({ noOrca: true, ghScopes: "'repo', 'project'" });
    const done = await install(scoped, { yes: true });
    expect(done.counts).toEqual({ refresh: 0, init: 1 });
    expect(done.text).toContain('https://github.com/users/acme/projects/7');
    expect(done.state.githubSetup?.projectUrl).toBe('https://github.com/users/acme/projects/7');

    const org = makeFakeMachine({
      noOrca: true,
      ghScopes: "'project'",
      ghOwnerType: 'Organization',
    });
    expect((await install(org, { yes: true })).text).toContain(
      'https://github.com/orgs/acme/projects/7',
    );

    const broken = makeFakeMachine({ noOrca: true, ghScopes: "'project'" });
    const failed = await install(broken, { yes: true }, { failInit: true });
    expect(failed.text).toContain('GraphQL exploded');
    expect(failed.state.stopped).toBeUndefined();
    expect(failed.state.summary).not.toBeNull();

    const off = makeFakeMachine({ noOrca: true, ghScopes: "'project'" });
    const skipped = await install(off, { yes: true, github: false });
    expect(skipped.counts).toEqual({ refresh: 0, init: 0 });
    // Detection still reads `gh auth status`; nothing else touches gh.
    expect(
      off.ghCalls().filter((call) => call.args[0] !== 'auth' || call.args[1] !== 'status'),
    ).toEqual([]);
  });
});
