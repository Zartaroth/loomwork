import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findRawEnvUses, scanTestFiles } from './support/raw-env-scan.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const SPREAD_SAMPLE = [
  "import { execFile } from 'node:child_process';",
  'const env = { ...process.env, HOME: tmp };',
  "execFile('loomwork', [], { env });",
].join('\n');

describe('AC3: no test spawns a process with an env built from process.env', () => {
  it('flags a spread of process.env in a file that spawns', () => {
    const found = findRawEnvUses('sample.test.ts', SPREAD_SAMPLE);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ line: 2, problem: 'spreads process.env' });
  });

  it('flags env: process.env, Object.assign and structuredClone', () => {
    const lines = [
      "import { spawnSync } from 'node:child_process';",
      "spawnSync('git', [], { env: process.env });",
      'const a = Object.assign({}, process.env, { X: "1" });',
      'const b = structuredClone(process.env);',
    ].join('\n');
    expect(findRawEnvUses('sample.test.ts', lines).map((v) => v.line)).toEqual([2, 3, 4]);
  });

  it('flags a sample file found under packages/*/src/**/__tests__', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'lw-guard-'));
    temps.push(root);
    const dir = path.join(root, 'packages', 'demo', 'src', '__tests__');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'leaky.integration.test.ts'), SPREAD_SAMPLE);
    const found = scanTestFiles(root);
    expect(found.map((v) => v.file)).toEqual([
      path.join('packages', 'demo', 'src', '__tests__', 'leaky.integration.test.ts'),
    ]);
  });

  it('accepts reads of single keys, files that never spawn and lines carrying the allow marker', () => {
    const reads =
      "import { execFile } from 'node:child_process';\ndelete process.env.X;\nconst h = process.env.HOME;";
    expect(findRawEnvUses('a.test.ts', reads)).toEqual([]);
    expect(findRawEnvUses('b.test.ts', 'const env = { ...process.env };')).toEqual([]);
    const allowed = `${SPREAD_SAMPLE.replace('tmp };', 'tmp }; // isolated-env: allow — reads the real PATH to find git')}`;
    expect(findRawEnvUses('c.test.ts', allowed)).toEqual([]);
  });

  it('passes on the repository', () => {
    const found = scanTestFiles(REPO_ROOT, ['no-raw-env-spawn.test.ts', 'raw-env-scan.ts']);
    expect(found, found.map((v) => `${v.file}:${v.line} ${v.problem}`).join('\n')).toEqual([]);
  });
});
