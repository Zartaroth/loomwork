import { describe, expect, it } from 'vitest';
import { makeDetectEnv, makeTempRoot } from '../../__tests__/helpers.ts';
import { scriptedPort } from '../../__tests__/scripted-port.ts';
import { runInstaller } from '../../steps/index.ts';
import { fakeRunner, makeIo } from './fakes.ts';

const ISSUES = JSON.stringify([
  {
    number: 12,
    title: 'Login fails',
    body: 'Steps to reproduce',
    labels: [{ name: 'bug' }],
    url: 'https://github.com/acme/app/issues/12',
  },
  {
    number: 20,
    title: 'A pull request',
    body: 'PR body',
    labels: [],
    url: 'https://github.com/acme/app/pull/20',
  },
  {
    number: 15,
    title: 'Add export',
    body: 'Please add CSV export',
    labels: [],
    url: 'https://github.com/acme/app/issues/15',
  },
]);

async function adopt(flags: Record<string, unknown>, mode = 'adopt') {
  const { run, calls } = fakeRunner({ tree: ['README.md'], issues: ISSUES });
  const lines: string[] = [];
  const { io, tickets } = makeIo(scriptedPort(), lines);
  const state = await runInstaller({
    detectEnv: makeDetectEnv({ root: makeTempRoot(), run }),
    flags: { yes: true, mode, name: 'demo', prefix: 'DM', tools: ['claude'], ...flags },
    io,
    nodeRange: '>=22',
  } as Parameters<typeof runInstaller>[0]);
  return { state, tickets, calls, lines };
}

describe('AC4: issue import', () => {
  it('AC4: two issues and one pull request give two proposed tickets under the first ticket', async () => {
    const { tickets, calls } = await adopt({ importIssues: true });
    const list = calls.find((call) => call.command === 'gh');
    expect(list?.args.slice(0, 3)).toEqual(['issue', 'list', '--state']);
    expect(list?.args).toContain('open');
    expect(list?.args).toContain('number,title,body,labels,url');
    const first = tickets.created[0]!;
    expect(tickets.proposed).toHaveLength(2);
    expect(tickets.proposed.map((ticket) => ticket.input.title)).toEqual([
      'Login fails',
      'Add export',
    ]);
    const [login] = tickets.proposed;
    expect(login!.input).toMatchObject({
      parent: first.id,
      importedFrom: { issue: 12, url: 'https://github.com/acme/app/issues/12' },
    });
    expect(String(login!.input.spec)).toContain('https://github.com/acme/app/issues/12');
    expect(String(login!.input.spec)).toContain('Steps to reproduce');
    expect(String(login!.input.spec)).toContain('Imported from GitHub');
    expect(login!.input).not.toHaveProperty('github');
  });

  it('AC4: without opt-in nothing is imported and gh is not called', async () => {
    const { tickets, calls } = await adopt({});
    expect(tickets.proposed).toHaveLength(0);
    expect(calls.some((call) => call.command === 'gh')).toBe(false);
  });

  it('AC4: the summary states the [ID] title rule', async () => {
    const { lines, state } = await adopt({ importIssues: true });
    const output = lines.join('\n');
    expect(output).toContain('[ID]');
    expect(output).toMatch(/approv/i);
    expect(state.summary?.warnings.join(' ')).toContain('[ID]');
  });

  it('AC4: a failing gh does not stop the install', async () => {
    const { run } = fakeRunner({ tree: ['README.md'] });
    const failing = (command: string, args: readonly string[]) =>
      command === 'gh' ? { code: 1, stdout: '', stderr: 'auth' } : run(command, args);
    const { io, tickets } = makeIo(scriptedPort());
    const state = await runInstaller({
      detectEnv: makeDetectEnv({ root: makeTempRoot(), run: failing }),
      flags: { yes: true, mode: 'adopt', name: 'demo', tools: ['claude'], importIssues: true },
      io,
      nodeRange: '>=22',
    } as Parameters<typeof runInstaller>[0]);
    expect(state.stopped).toBeUndefined();
    expect(tickets.proposed).toHaveLength(0);
    expect(state.summary?.warnings.join(' ')).toMatch(/gh/);
  });
});
