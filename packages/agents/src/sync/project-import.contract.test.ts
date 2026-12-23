import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkAgentFiles, syncAgentFiles } from '../index.ts';

const VARS = {
  projectName: 'Demo',
  ticketPrefix: 'DM',
  language: 'en',
  packageManager: 'pnpm',
  date: '2026-12-23',
};
const TOOLS = ['claude', 'antigravity'] as const;
const CLAUDE = '# Project instructions\n\n@AGENTS.md\n';
const GEMINI = '@AGENTS.md\n';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempRoot(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lw-agents-import-'));
  dirs.push(dir);
  return dir;
}

function write(root: string, rel: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), content, 'utf8');
}

function read(root: string, rel: string): string {
  return readFileSync(path.join(root, rel), 'utf8');
}

describe('AC1: a project file that imports AGENTS.md is satisfied', () => {
  it('AC1: check is ok and sync keeps both files byte for byte, with and without force', () => {
    const root = tempRoot();
    write(root, 'CLAUDE.md', CLAUDE);
    write(root, 'GEMINI.md', GEMINI);
    syncAgentFiles({ root, tools: [...TOOLS], templateVars: VARS });
    expect(read(root, 'CLAUDE.md')).toBe(CLAUDE);
    expect(read(root, 'GEMINI.md')).toBe(GEMINI);

    const check = checkAgentFiles({ root, tools: [...TOOLS], templateVars: VARS });
    expect(check.ok).toBe(true);
    expect(check.conflicts).toEqual([]);

    for (const force of [false, true]) {
      const result = syncAgentFiles({ root, tools: [...TOOLS], templateVars: VARS, force });
      expect(result.kept).toEqual(['CLAUDE.md', 'GEMINI.md']);
      expect(result.conflicts).toEqual([]);
      expect(result.overwritten).toEqual([]);
      expect(read(root, 'CLAUDE.md')).toBe(CLAUDE);
      expect(read(root, 'GEMINI.md')).toBe(GEMINI);
    }
  });

  it('AC1: the import line may be indented or have trailing spaces', () => {
    const root = tempRoot();
    write(root, 'CLAUDE.md', '# Mine\n  @AGENTS.md  \n');
    const result = syncAgentFiles({ root, tools: ['claude'], templateVars: VARS, dryRun: true });
    expect(result.kept).toEqual(['CLAUDE.md']);
  });
});

describe('AC2: a project file without the import is still a conflict', () => {
  it('AC2: mentioning AGENTS.md inside other text is not the import', () => {
    const root = tempRoot();
    write(root, 'CLAUDE.md', '# Mine\nSee @AGENTS.md.md and AGENTS.md for rules\n');
    const check = checkAgentFiles({ root, tools: ['claude'], templateVars: VARS });
    expect(check.ok).toBe(false);
    expect(check.conflicts).toEqual(['CLAUDE.md']);
    const result = syncAgentFiles({ root, tools: ['claude'], templateVars: VARS });
    expect(result.conflicts).toEqual(['CLAUDE.md']);
    expect(result.kept).toEqual([]);
  });

  it('AC2: force still overwrites a hand-written file without the import', () => {
    const root = tempRoot();
    write(root, 'CLAUDE.md', '# hand written\n');
    const result = syncAgentFiles({ root, tools: ['claude'], templateVars: VARS, force: true });
    expect(result.overwritten).toEqual(['CLAUDE.md']);
    expect(read(root, 'CLAUDE.md')).toContain('@AGENTS.md');
  });
});
