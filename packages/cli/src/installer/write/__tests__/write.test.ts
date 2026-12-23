import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { fakeBacklog, makeTempRoot } from '../../__tests__/helpers.ts';
import { writeAll, type WriteInput } from '../index.ts';

function input(root: string, overrides: Partial<WriteInput> = {}): WriteInput {
  return {
    root,
    project: { name: 'demo', prefix: 'DM', language: 'en' },
    tools: ['claude'],
    roster: { orchestrator: { tool: 'claude' } },
    orcaMode: 'manual',
    packageManager: 'pnpm',
    ...overrides,
  };
}

describe('AC4: write step never overwrites', () => {
  it('AC4: an existing doc file is kept and listed as skipped', async () => {
    const root = makeTempRoot();
    mkdirSync(path.join(root, 'docs'));
    writeFileSync(path.join(root, 'docs/constitution.md'), 'MINE\n');
    const report = await writeAll(input(root), fakeBacklog());
    expect(readFileSync(path.join(root, 'docs/constitution.md'), 'utf8')).toBe('MINE\n');
    expect(report.docs.skipped).toContain('docs/constitution.md');
    expect(report.docs.created).toContain('docs/lessons.md');
  });

  it('AC4: a second run changes nothing', async () => {
    const root = makeTempRoot();
    await writeAll(input(root), fakeBacklog());
    const again = await writeAll(input(root), fakeBacklog());
    expect(again.docs.created).toEqual([]);
    expect(again.agents.created).toEqual([]);
    expect(again.agents.updated).toEqual([]);
    expect(again.gitignore).toBe('unchanged');
  });

  it('AC4: .gitignore gets only the missing Loomwork lines', async () => {
    const root = makeTempRoot();
    writeFileSync(path.join(root, '.gitignore'), 'node_modules/\n');
    const report = await writeAll(input(root), fakeBacklog());
    expect(report.gitignore).toBe('updated');
    expect(readFileSync(path.join(root, '.gitignore'), 'utf8')).toBe(
      'node_modules/\n.loomwork/\n.loomwork-cache/\n',
    );
  });
});

describe('AC5: orca.yaml', () => {
  it('AC5: Orca mode writes scripts.setup for the detected package manager', async () => {
    const root = makeTempRoot();
    const report = await writeAll(
      input(root, { orcaMode: 'orca', packageManager: 'pnpm' }),
      fakeBacklog(),
    );
    const parsed = parseYaml(readFileSync(path.join(root, 'orca.yaml'), 'utf8')) as {
      scripts: { setup: string };
    };
    expect(parsed.scripts.setup).toMatch(/^pnpm install/);
    expect(report.orcaYaml).toBe('created');
    const npmRoot = makeTempRoot();
    await writeAll(input(npmRoot, { orcaMode: 'orca', packageManager: 'npm' }), fakeBacklog());
    expect(readFileSync(path.join(npmRoot, 'orca.yaml'), 'utf8')).toMatch(
      /setup: npm (ci|install)/,
    );
  });

  it('AC5: an existing orca.yaml is left untouched and manual mode writes none', async () => {
    const root = makeTempRoot();
    writeFileSync(path.join(root, 'orca.yaml'), 'scripts:\n  setup: make deps\n');
    const report = await writeAll(input(root, { orcaMode: 'orca' }), fakeBacklog());
    expect(readFileSync(path.join(root, 'orca.yaml'), 'utf8')).toBe(
      'scripts:\n  setup: make deps\n',
    );
    expect(report.orcaYaml).toBe('skipped');
    const manual = makeTempRoot();
    expect((await writeAll(input(manual), fakeBacklog())).orcaYaml).toBe('not-applicable');
  });
});
