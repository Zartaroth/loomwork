import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeDetectEnv, makeTempRoot } from '../../__tests__/helpers.ts';
import { scriptedPort } from '../../__tests__/scripted-port.ts';
import { runInstaller } from '../../steps/index.ts';
import { fakeRunner, makeIo } from './fakes.ts';

function put(root: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content, 'utf8');
}

function makeBase(): string {
  const base = makeTempRoot();
  put(base, 'AGENTS.md', '# Base rules\nKeep me\n');
  put(base, 'docs/adr/0001-base.md', '# ADR 1\n');
  put(base, 'docs/guide.md', '# Guide\n');
  put(base, 'src/index.ts', 'BASE\n');
  put(base, '.git/HEAD', 'ref: refs/heads/main\n');
  return base;
}

async function installBase(source: (base: string) => string, cloneFrom?: string) {
  const base = makeBase();
  const root = makeTempRoot();
  put(root, 'src/index.ts', 'MINE\n');
  const { run, calls } = fakeRunner({ tree: null, cloneFrom: cloneFrom ?? base });
  const lines: string[] = [];
  const { io, tickets } = makeIo(scriptedPort(), lines);
  const state = await runInstaller({
    detectEnv: makeDetectEnv({ root, run }),
    flags: {
      yes: true,
      mode: 'base',
      base: source(base),
      name: 'demo',
      prefix: 'DM',
      tools: ['claude'],
    },
    io,
    nodeRange: '>=22',
  } as Parameters<typeof runInstaller>[0]);
  return { root, state, tickets, calls };
}

function expectMerged(root: string): void {
  expect(readFileSync(path.join(root, 'docs/adr/0001-base.md'), 'utf8')).toBe('# ADR 1\n');
  expect(readFileSync(path.join(root, 'docs/guide.md'), 'utf8')).toBe('# Guide\n');
  expect(existsSync(path.join(root, '.git'))).toBe(false);
  expect(readFileSync(path.join(root, 'src/index.ts'), 'utf8')).toBe('MINE\n');
  const agents = readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  expect(agents.startsWith('# Base rules\nKeep me\n')).toBe(true);
  expect(agents).toContain('loomwork:agents:begin');
  expect(existsSync(path.join(root, 'docs/constitution.md'))).toBe(true);
}

describe('AC2: From a base', () => {
  it('AC2: copies a local path, keeps existing files and merges AGENTS.md', async () => {
    const { root, state, tickets } = await installBase((base) => base);
    expectMerged(root);
    expect(state.written?.base?.skipped).toContain('src/index.ts');
    expect(state.written?.base?.copied).toContain('docs/guide.md');
    const first = tickets.created[0]!.input;
    expect(first).toMatchObject({ role: 'orchestrator', type: 'docs' });
    for (const file of ['AGENTS.md', 'docs/adr/0001-base.md', 'docs/guide.md']) {
      expect(String(first.spec)).toContain(file);
    }
    expect(String(first.spec)).toContain('loomwork-init-docs');
  });

  it('AC2: a base document is not marked as a draft, and a base file is never replaced by a template', async () => {
    const { root } = await installBase((base) => base);
    expect(readFileSync(path.join(root, 'docs/guide.md'), 'utf8')).not.toContain('status: draft');
  });

  it('AC2: clones a URL shallowly into a temporary folder and cleans it up', async () => {
    const url = 'https://github.com/acme/base.git';
    const { root, calls } = await installBase(() => url);
    expectMerged(root);
    const clone = calls.find((call) => call.command === 'git' && call.args[0] === 'clone');
    expect(clone?.args).toEqual(expect.arrayContaining(['--depth', '1', url]));
    const destination = String(clone?.args.at(-1));
    expect(destination.startsWith(root)).toBe(false);
    expect(existsSync(destination)).toBe(false);
  });
});
