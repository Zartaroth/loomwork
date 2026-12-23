import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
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
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempRoot(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lw-agents-sync-'));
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

describe('AC4: sync and check engine', () => {
  it('AC4: check is clean right after sync and a second sync changes nothing', () => {
    const root = tempRoot();
    const first = syncAgentFiles({ root, tools: ['claude', 'cursor'], templateVars: VARS });
    expect(first.created).toContain('CLAUDE.md');
    expect(first.created).toContain('AGENTS.md');
    const check = checkAgentFiles({ root, tools: ['claude', 'cursor'], templateVars: VARS });
    expect(check).toMatchObject({ ok: true, missing: [], drifted: [], stale: [], conflicts: [] });
    const second = syncAgentFiles({ root, tools: ['claude', 'cursor'], templateVars: VARS });
    expect(second.created).toEqual([]);
    expect(second.updated).toEqual([]);
    expect(second.removed).toEqual([]);
    expect(second.unchanged).toContain('CLAUDE.md');
  });

  it('AC4: check names a file that was edited, deleted or left stale', () => {
    const root = tempRoot();
    const all = ['claude', 'copilot'] as const;
    syncAgentFiles({ root, tools: [...all], templateVars: VARS });
    write(root, 'CLAUDE.md', `${read(root, 'CLAUDE.md')}\nhand edit\n`);
    rmSync(path.join(root, '.github/copilot-instructions.md'));
    const check = checkAgentFiles({ root, tools: ['claude'], templateVars: VARS });
    expect(check.ok).toBe(false);
    expect(check.drifted).toContain('CLAUDE.md');
    expect(check.stale).toContain('.github/instructions/loomwork-worker.instructions.md');
    const missing = checkAgentFiles({ root, tools: [...all], templateVars: VARS });
    expect(missing.missing).toContain('.github/copilot-instructions.md');
  });

  it('AC4: sync removes stale generated files and never a file without the header', () => {
    const root = tempRoot();
    syncAgentFiles({ root, tools: ['claude', 'copilot'], templateVars: VARS });
    write(root, '.github/instructions/mine.instructions.md', '# Mine, no header\n');
    const result = syncAgentFiles({ root, tools: ['claude'], templateVars: VARS });
    expect(result.removed).toContain('.github/copilot-instructions.md');
    expect(result.removed).toContain('.github/instructions/loomwork-worker.instructions.md');
    expect(existsSync(path.join(root, '.github/copilot-instructions.md'))).toBe(false);
    expect(read(root, '.github/instructions/mine.instructions.md')).toBe('# Mine, no header\n');
    expect(result.removed).not.toContain('.github/instructions/mine.instructions.md');
  });

  it('AC4: a target without the header is a conflict, left untouched unless forced', () => {
    const root = tempRoot();
    write(root, 'CLAUDE.md', '# hand written\n');
    const result = syncAgentFiles({ root, tools: ['claude'], templateVars: VARS });
    expect(result.conflicts).toEqual(['CLAUDE.md']);
    expect(read(root, 'CLAUDE.md')).toBe('# hand written\n');
    const check = checkAgentFiles({ root, tools: ['claude'], templateVars: VARS });
    expect(check.ok).toBe(false);
    expect(check.conflicts).toEqual(['CLAUDE.md']);
    const forced = syncAgentFiles({ root, tools: ['claude'], templateVars: VARS, force: true });
    expect(forced.overwritten).toEqual(['CLAUDE.md']);
    expect(read(root, 'CLAUDE.md')).toContain('@AGENTS.md');
  });

  it('AC4: dry run reports the plan and writes nothing', () => {
    const root = tempRoot();
    const result = syncAgentFiles({ root, tools: ['codex'], templateVars: VARS, dryRun: true });
    expect(result.created).toContain('AGENTS.md');
    expect(existsSync(path.join(root, 'AGENTS.md'))).toBe(false);
  });

  it('AC4: sync keeps text outside the AGENTS.md block of an existing file', () => {
    const root = tempRoot();
    write(root, 'AGENTS.md', '# Mine\n\nKeep me.\n');
    syncAgentFiles({ root, tools: ['codex'], templateVars: VARS });
    expect(read(root, 'AGENTS.md').startsWith('# Mine\n\nKeep me.\n')).toBe(true);
  });
});
