import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeDetectEnv, makeTempRoot } from '../../__tests__/helpers.ts';
import { scriptedPort } from '../../__tests__/scripted-port.ts';
import { runInstaller } from '../../steps/index.ts';
import { makeIo } from './fakes.ts';

const FILES: Record<string, string> = {
  'README.md': '# Existing app\n',
  'docs/adr/0001-x.md': '# ADR\n',
  'package.json': JSON.stringify(
    { name: 'existing', scripts: { test: 'vitest run', lint: 'eslint .' } },
    null,
    2,
  ),
};

function makeAdoptRepo(): string {
  const root = makeTempRoot();
  for (const [file, content] of Object.entries(FILES)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content, 'utf8');
  }
  return root;
}

describe('AC3: Adopt', () => {
  it('AC3: surveys the repo, embeds the survey in the first ticket and changes no file', async () => {
    const root = makeAdoptRepo();
    const { io, tickets } = makeIo(scriptedPort());
    const state = await runInstaller({
      detectEnv: makeDetectEnv({ root }),
      flags: { yes: true, mode: 'adopt', name: 'existing', prefix: 'EX', tools: ['claude'] },
      io,
      nodeRange: '>=22',
    });
    const survey = (state as unknown as { survey: Record<string, unknown> }).survey;
    expect(survey.manifests).toContain('package.json');
    expect(survey.docs).toContain('README.md');
    expect(survey.adrs).toContain('docs/adr/0001-x.md');
    expect(survey.scripts).toMatchObject({ test: 'vitest run', lint: 'eslint .' });
    const first = tickets.created[0]!.input;
    expect(first).toMatchObject({ role: 'orchestrator', type: 'docs', size: 'L' });
    expect(String(first.title)).toContain('Adopt: draft the constitution and SDD from the code');
    for (const text of ['README.md', 'docs/adr/0001-x.md', 'package.json', 'vitest run']) {
      expect(String(first.spec)).toContain(text);
    }
    expect(String(first.spec)).toContain('loomwork-adopt');
    expect(String(first.spec)).toContain('loomwork-init-docs');
    for (const [file, content] of Object.entries(FILES)) {
      expect(readFileSync(path.join(root, file), 'utf8')).toBe(content);
    }
    expect(readFileSync(path.join(root, 'docs/constitution.md'), 'utf8')).not.toContain(
      'status: draft',
    );
  });

  it('AC3: understands other manifests', async () => {
    const root = makeTempRoot();
    writeFileSync(path.join(root, 'go.mod'), 'module example.com/x\n');
    writeFileSync(path.join(root, 'Cargo.toml'), '[package]\nname = "x"\n');
    const { io } = makeIo(scriptedPort());
    const state = await runInstaller({
      detectEnv: makeDetectEnv({ root }),
      flags: { yes: true, mode: 'adopt', name: 'x', tools: ['claude'] },
      io,
      nodeRange: '>=22',
    });
    const survey = (state as unknown as { survey: { manifests: string[] } }).survey;
    expect(survey.manifests).toEqual(expect.arrayContaining(['go.mod', 'Cargo.toml']));
  });
});
