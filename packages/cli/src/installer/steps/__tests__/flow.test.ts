import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  NOT_A_GIT_REPO,
  fakeBacklog,
  makeDetectEnv,
  makeTempRoot,
} from '../../__tests__/helpers.ts';
import { scriptedPort } from '../../__tests__/scripted-port.ts';
import { STEP_IDS, runInstaller } from '../index.ts';

const LOCKFILE = 'pnpm-lock.yaml';

describe('AC4: the scripted flow', () => {
  it('AC4: goes through every step in order, using the scripted answers', async () => {
    const root = makeTempRoot();
    writeFileSync(path.join(root, LOCKFILE), '');
    const prompts = scriptedPort({
      name: 'Acme',
      language: 'es',
      prefix: 'ACM',
      tools: ['claude', 'cursor'],
      'roster.accept': true,
    });
    const backlog = fakeBacklog();
    const state = await runInstaller({
      detectEnv: makeDetectEnv({ root, bins: { claude: '/bin/claude' } }),
      flags: {},
      io: { prompts, out: () => {}, backlog },
      nodeRange: '>=22',
    });
    expect(STEP_IDS).toEqual([
      'checks',
      'mode',
      'interview',
      'tools',
      'orca',
      'roster',
      'orca-sync',
      'github',
      'write',
      'external-setup',
      'summary',
    ]);
    expect(state.completed).toEqual(STEP_IDS);
    expect(state.project).toEqual({ name: 'Acme', language: 'es', prefix: 'ACM' });
    expect(state.tools).toEqual(['claude', 'cursor']);
    expect(state.orca.mode).toBe('manual');
    expect(backlog.inits).toHaveLength(1);
    expect(backlog.inits[0]).toMatchObject({ name: 'Acme', prefix: 'ACM', language: 'es' });
    expect(existsSync(path.join(root, 'AGENTS.md'))).toBe(true);
    expect(existsSync(path.join(root, '.cursor'))).toBe(true);
  });

  it('AC4: the mode step offers all three modes (LW-0018 enables base and adopt)', async () => {
    const root = makeTempRoot();
    let options: Array<{ value: string; disabled?: boolean }> = [];
    const prompts = scriptedPort();
    const select = prompts.select;
    prompts.select = async (q) => {
      if (q.id === 'mode') {
        options = q.options as unknown as typeof options;
      }
      return select(q);
    };
    await runInstaller({
      detectEnv: makeDetectEnv({ root }),
      flags: {},
      io: { prompts, out: () => {}, backlog: fakeBacklog() },
      nodeRange: '>=22',
    });
    expect(options.filter((o) => o.disabled !== true).map((o) => o.value)).toEqual([
      'new',
      'base',
      'adopt',
    ]);
    expect(options.map((o) => o.value)).toEqual(['new', 'base', 'adopt']);
  });

  it('AC4: a failing required check stops before writing anything', async () => {
    const root = makeTempRoot();
    const backlog = fakeBacklog();
    const prompts = scriptedPort();
    const state = await runInstaller({
      detectEnv: makeDetectEnv({ root, run: () => NOT_A_GIT_REPO }),
      flags: { yes: true },
      io: { prompts, out: () => {}, backlog },
      nodeRange: '>=22',
    });
    expect(state.stopped?.reason).toContain('git');
    expect(state.completed).toEqual(['checks']);
    expect(backlog.inits).toEqual([]);
    expect(readdirSync(root)).toEqual([]);
    expect(prompts.asked).toEqual([]);
  });

  it('AC4: an existing doc file is never overwritten by the flow', async () => {
    const root = makeTempRoot();
    mkdirSync(path.join(root, 'docs'));
    writeFileSync(path.join(root, 'docs/lessons.md'), 'KEEP\n');
    const state = await runInstaller({
      detectEnv: makeDetectEnv({ root }),
      flags: { yes: true, name: 'demo', tools: ['claude'] },
      io: { prompts: scriptedPort(), out: () => {}, backlog: fakeBacklog() },
      nodeRange: '>=22',
    });
    expect(readFileSync(path.join(root, 'docs/lessons.md'), 'utf8')).toBe('KEEP\n');
    expect(state.written?.docs.skipped).toContain('docs/lessons.md');
  });

  it('AC5: with Orca detected the flow writes orca.yaml for the package manager', async () => {
    const root = makeTempRoot();
    writeFileSync(path.join(root, LOCKFILE), '');
    const state = await runInstaller({
      detectEnv: makeDetectEnv({
        root,
        bins: { 'orca-ide': '/usr/bin/orca-ide' },
        run: (command) => ({
          code: command === 'git' || command === '/usr/bin/orca-ide' ? 0 : 127,
          stdout: '',
          stderr: '',
        }),
      }),
      flags: { yes: true, name: 'demo', tools: ['claude'] },
      io: { prompts: scriptedPort(), out: () => {}, backlog: fakeBacklog() },
      nodeRange: '>=22',
    });
    expect(state.orca.mode).toBe('orca');
    expect(readFileSync(path.join(root, 'orca.yaml'), 'utf8')).toContain('pnpm install');
  });
});
