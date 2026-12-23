import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GENERATED_MARKER,
  checkAgentFiles,
  generateAgentFiles,
  resolveTools,
  syncAgentFiles,
  type AgentTool,
} from '../index.ts';
import { SKILL_NAMES } from '../testing/paths.ts';
import { firstBodyLine, splitFrontmatter } from '../testing/frontmatter.ts';

const VARS = {
  projectName: 'Demo',
  ticketPrefix: 'DM',
  language: 'en',
  packageManager: 'pnpm',
  date: '2026-12-23',
};
const NEW_TOOLS = ['windsurf', 'aider', 'zed'] as const satisfies readonly AgentTool[];
const AIDER_CONF = '.aider.conf.yml';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempRoot(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lw-more-tools-'));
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

function syncNew(root: string, force = false) {
  return syncAgentFiles({ root, tools: [...NEW_TOOLS], templateVars: VARS, force });
}

function checkNew(root: string) {
  return checkAgentFiles({ root, tools: [...NEW_TOOLS], templateVars: VARS });
}

describe('AC1: tool ids', () => {
  it('AC1: windsurf, aider and zed resolve from --tools, agents.tools and the roster', () => {
    const result = resolveTools({
      rosterTools: ['claude'],
      flagTools: ['Windsurf', 'aider', 'zed', 'manual'],
    });
    expect([...result.tools].sort()).toEqual(['aider', 'windsurf', 'zed']);
    expect(result.unknown).toEqual([]);
    expect(resolveTools({ rosterTools: ['zed'] }).tools).toEqual(['zed']);
  });
});

describe('AC1: generated files', () => {
  it('AC1: Windsurf gets AGENTS.md and one model_decision rule per skill with the header after the frontmatter', () => {
    const files = generateAgentFiles({ tools: ['windsurf'], agentsMd: null, templateVars: VARS });
    const paths = files.map((f) => f.path);
    expect(paths).toContain('AGENTS.md');
    for (const skill of SKILL_NAMES) {
      const rule = files.find((f) => f.path === `.windsurf/rules/${skill}.md`);
      expect(rule, skill).toBeDefined();
      const { frontmatter } = splitFrontmatter(rule!.content);
      expect(frontmatter?.trigger).toBe('model_decision');
      expect(typeof frontmatter?.description).toBe('string');
      expect(firstBodyLine(rule!.content)).toContain(GENERATED_MARKER);
      expect(rule!.content).not.toContain('](references/');
    }
  });

  it('AC1: Aider gets CONVENTIONS.md and a .aider.conf.yml reading AGENTS.md and CONVENTIONS.md', () => {
    const files = generateAgentFiles({ tools: ['aider'], agentsMd: null, templateVars: VARS });
    const conventions = files.find((f) => f.path === 'CONVENTIONS.md');
    expect(conventions?.content).toContain(GENERATED_MARKER);
    expect(conventions?.content).toContain('AGENTS.md');
    for (const skill of SKILL_NAMES) {
      expect(conventions?.content).toContain(skill);
    }
    const conf = files.find((f) => f.path === AIDER_CONF);
    expect(parse(conf!.content)).toEqual({ read: ['AGENTS.md', 'CONVENTIONS.md'] });
  });

  it('AC1: Zed gets a .rules file that mirrors AGENTS.md, since Zed uses the first match', () => {
    const files = generateAgentFiles({ tools: ['zed'], agentsMd: null, templateVars: VARS });
    const agents = files.find((f) => f.path === 'AGENTS.md')!;
    const rules = files.find((f) => f.path === '.rules')!;
    expect(firstBodyLine(rules.content)).toContain(GENERATED_MARKER);
    expect(rules.content).toContain(agents.content);
    for (const skill of SKILL_NAMES) {
      expect(files.map((f) => f.path)).toContain(`.agents/skills/${skill}/SKILL.md`);
    }
  });

  it('AC1: sync writes the files, and a second run changes nothing', () => {
    const root = tempRoot();
    const first = syncNew(root);
    for (const rel of ['AGENTS.md', 'CONVENTIONS.md', '.rules', AIDER_CONF]) {
      expect(first.created, rel).toContain(rel);
    }
    expect(first.created).toContain(`.windsurf/rules/${SKILL_NAMES[0]}.md`);
    expect(read(root, 'CONVENTIONS.md')).toContain(GENERATED_MARKER);
    expect(read(root, '.rules')).toContain(GENERATED_MARKER);
    expect(checkNew(root)).toMatchObject({ ok: true });
    const second = syncNew(root);
    expect(second.created).toEqual([]);
    expect(second.updated).toEqual([]);
    expect(second.removed).toEqual([]);
    expect(second.conflicts).toEqual([]);
  });
});

describe('AC2: check, conflicts and stale files', () => {
  it('AC2: check fails when a new file is missing', () => {
    const root = tempRoot();
    syncNew(root);
    rmSync(path.join(root, 'CONVENTIONS.md'));
    rmSync(path.join(root, `.windsurf/rules/${SKILL_NAMES[0]}.md`));
    const result = checkNew(root);
    expect(result.ok).toBe(false);
    expect(result.missing).toEqual(
      expect.arrayContaining(['CONVENTIONS.md', `.windsurf/rules/${SKILL_NAMES[0]}.md`]),
    );
  });

  it('AC2: check fails when a new file was edited', () => {
    const root = tempRoot();
    syncNew(root);
    write(root, '.rules', `${read(root, '.rules')}\nhand edit\n`);
    const result = checkNew(root);
    expect(result.ok).toBe(false);
    expect(result.drifted).toContain('.rules');
    expect(syncNew(root).updated).toContain('.rules');
  });

  it('AC2: .rules goes stale with AGENTS.md: editing AGENTS.md outside the block is drift', () => {
    const root = tempRoot();
    syncNew(root);
    write(root, 'AGENTS.md', `# My rules\n\n${read(root, 'AGENTS.md')}`);
    expect(checkNew(root).drifted).toContain('.rules');
  });

  it('AC2: check fails on stale files when a tool is dropped, and sync removes them', () => {
    const root = tempRoot();
    syncNew(root);
    const without = { root, tools: ['aider' as const], templateVars: VARS };
    const result = checkAgentFiles(without);
    expect(result.ok).toBe(false);
    expect(result.stale).toEqual(
      expect.arrayContaining(['.rules', `.windsurf/rules/${SKILL_NAMES[0]}.md`]),
    );
    syncAgentFiles(without);
    expect(() => read(root, '.rules')).toThrow();
    expect(read(root, AIDER_CONF)).toContain('CONVENTIONS.md');
  });

  it('AC2: a hand-written file is a conflict and is not overwritten without --force', () => {
    const root = tempRoot();
    write(root, 'CONVENTIONS.md', '# Mine\n');
    write(root, '.rules', '# Mine too\n');
    write(root, `.windsurf/rules/${SKILL_NAMES[0]}.md`, '# Mine three\n');
    const result = syncNew(root);
    expect(result.conflicts).toEqual(
      expect.arrayContaining(['CONVENTIONS.md', '.rules', `.windsurf/rules/${SKILL_NAMES[0]}.md`]),
    );
    expect(read(root, 'CONVENTIONS.md')).toBe('# Mine\n');
    expect(read(root, '.rules')).toBe('# Mine too\n');
    expect(checkNew(root).ok).toBe(false);
    const forced = syncNew(root, true);
    expect(forced.overwritten).toEqual(expect.arrayContaining(['CONVENTIONS.md', '.rules']));
    expect(read(root, 'CONVENTIONS.md')).toContain(GENERATED_MARKER);
  });
});

describe('AC3: .aider.conf.yml is merged, never replaced', () => {
  const USER_CONF = [
    '# my aider setup',
    'model: sonnet',
    'dark-mode: true',
    'read:',
    '  - STYLE.md',
    '  - AGENTS.md',
    'auto-commits: false',
    '',
  ].join('\n');

  it('AC3: keeps every key and comment the user wrote and adds the entries once', () => {
    const root = tempRoot();
    write(root, AIDER_CONF, USER_CONF);
    const result = syncNew(root);
    expect(result.updated).toContain(AIDER_CONF);
    expect(result.conflicts).not.toContain(AIDER_CONF);
    const text = read(root, AIDER_CONF);
    expect(text).toContain('# my aider setup');
    expect(parse(text)).toEqual({
      model: 'sonnet',
      'dark-mode': true,
      read: ['STYLE.md', 'AGENTS.md', 'CONVENTIONS.md'],
      'auto-commits': false,
    });
    expect(checkNew(root).ok).toBe(true);
    const again = syncNew(root);
    expect(again.updated).toEqual([]);
    expect(read(root, AIDER_CONF)).toBe(text);
  });

  it('AC3: turns a string read: value into a list that keeps it', () => {
    const root = tempRoot();
    write(root, AIDER_CONF, 'read: STYLE.md\nmodel: sonnet\n');
    syncNew(root);
    expect(parse(read(root, AIDER_CONF))).toEqual({
      read: ['STYLE.md', 'AGENTS.md', 'CONVENTIONS.md'],
      model: 'sonnet',
    });
  });

  it('AC3: adds a read: list to a config that has none', () => {
    const root = tempRoot();
    write(root, AIDER_CONF, 'model: sonnet\n');
    syncNew(root);
    expect(parse(read(root, AIDER_CONF))).toEqual({
      model: 'sonnet',
      read: ['AGENTS.md', 'CONVENTIONS.md'],
    });
  });

  it('AC3: a config that cannot be parsed is reported, left untouched and not forced', () => {
    const root = tempRoot();
    write(root, AIDER_CONF, 'read: [unclosed\n  : :\n');
    const result = syncNew(root, true);
    expect(result.conflicts).toContain(AIDER_CONF);
    expect(result.overwritten).not.toContain(AIDER_CONF);
    expect(read(root, AIDER_CONF)).toBe('read: [unclosed\n  : :\n');
    expect(checkNew(root).conflicts).toContain(AIDER_CONF);
  });

  it('AC3: dropping aider leaves the user config alone', () => {
    const root = tempRoot();
    write(root, AIDER_CONF, USER_CONF);
    syncNew(root);
    const merged = read(root, AIDER_CONF);
    syncAgentFiles({ root, tools: ['windsurf'], templateVars: VARS });
    expect(read(root, AIDER_CONF)).toBe(merged);
  });
});

describe('AC4: the existing five tools keep their output', () => {
  it('AC4: selecting the old tools writes none of the new paths', () => {
    const files = generateAgentFiles({
      tools: ['claude', 'codex', 'antigravity', 'cursor', 'copilot'],
      agentsMd: null,
      templateVars: VARS,
    });
    const paths = files.map((f) => f.path);
    for (const unwanted of ['.rules', 'CONVENTIONS.md', AIDER_CONF]) {
      expect(paths).not.toContain(unwanted);
    }
    expect(paths.some((p) => p.startsWith('.windsurf/'))).toBe(false);
  });
});
