import { describe, expect, it } from 'vitest';
import { SKILL_NAMES, listSkillMarkdown, SKILLS_DIR } from '../testing/paths.ts';
import { firstBodyLine, splitFrontmatter } from '../testing/frontmatter.ts';
import {
  GENERATED_MARKER,
  generateAgentFiles,
  type AgentTool,
  type GeneratedFile,
} from '../index.ts';
import path from 'node:path';

const VARS = {
  projectName: 'Demo',
  ticketPrefix: 'DM',
  language: 'en',
  packageManager: 'pnpm',
  date: '2026-12-23',
};

function generate(tools: AgentTool[]): GeneratedFile[] {
  return [...generateAgentFiles({ tools, agentsMd: null, templateVars: VARS })];
}

function paths(files: readonly GeneratedFile[]): string[] {
  return files.map((file) => file.path);
}

function file(files: readonly GeneratedFile[], target: string): GeneratedFile {
  const found = files.find((entry) => entry.path === target);
  if (found === undefined) {
    throw new Error(`missing ${target}; got ${paths(files).join(', ')}`);
  }
  return found;
}

function referencesOf(skill: string): string[] {
  return listSkillMarkdown(skill)
    .map((full) => path.relative(path.join(SKILLS_DIR, skill), full).split(path.sep).join('/'))
    .filter((rel) => rel !== 'SKILL.md');
}

describe('AC1: files generated for each tool', () => {
  it('AC1: Claude Code gets CLAUDE.md importing AGENTS.md and skills with references', () => {
    const files = generate(['claude']);
    const claude = file(files, 'CLAUDE.md');
    expect(claude.content).toContain('@AGENTS.md');
    expect(claude.content).toContain(GENERATED_MARKER);
    expect(claude.content).toContain('loomwork agents sync');
    expect(firstBodyLine(claude.content)).toContain(GENERATED_MARKER);
    for (const skill of SKILL_NAMES) {
      const skillFile = file(files, `.claude/skills/${skill}/SKILL.md`);
      const { frontmatter } = splitFrontmatter(skillFile.content);
      expect(frontmatter?.name).toBe(skill);
      expect(typeof frontmatter?.description).toBe('string');
      expect(firstBodyLine(skillFile.content)).toContain(GENERATED_MARKER);
      for (const ref of referencesOf(skill)) {
        expect(paths(files)).toContain(`.claude/skills/${skill}/${ref}`);
      }
    }
    expect(paths(files)).toContain('AGENTS.md');
  });

  it('AC1: Codex gets AGENTS.md and Agent Skills under .agents/skills', () => {
    const files = generate(['codex']);
    expect(paths(files)).toContain('AGENTS.md');
    for (const skill of SKILL_NAMES) {
      const skillFile = file(files, `.agents/skills/${skill}/SKILL.md`);
      expect(splitFrontmatter(skillFile.content).frontmatter?.name).toBe(skill);
      expect(firstBodyLine(skillFile.content)).toContain(GENERATED_MARKER);
    }
    expect(paths(files).some((p) => p.startsWith('.claude/'))).toBe(false);
  });

  it('AC1: Antigravity/Gemini gets AGENTS.md, a GEMINI.md import and .agents/skills', () => {
    const files = generate(['antigravity']);
    const gemini = file(files, 'GEMINI.md');
    expect(gemini.content).toContain('@AGENTS.md');
    expect(gemini.content).toContain(GENERATED_MARKER);
    expect(paths(files)).toContain('AGENTS.md');
    for (const skill of SKILL_NAMES) {
      expect(paths(files)).toContain(`.agents/skills/${skill}/SKILL.md`);
    }
  });

  it('AC1: Cursor gets one valid .mdc rule per skill with the header after the frontmatter', () => {
    const files = generate(['cursor']);
    const rules = paths(files).filter((p) => p.startsWith('.cursor/rules/'));
    expect(rules).toHaveLength(SKILL_NAMES.length);
    for (const skill of SKILL_NAMES) {
      const rule = file(files, `.cursor/rules/${skill}.mdc`);
      const { frontmatter } = splitFrontmatter(rule.content);
      expect(typeof frontmatter?.description).toBe('string');
      expect(frontmatter?.alwaysApply).toBe(false);
      expect(firstBodyLine(rule.content)).toContain(GENERATED_MARKER);
    }
  });

  it('AC1: Cursor inlines references and points links at in-file anchors', () => {
    const rule = file(generate(['cursor']), '.cursor/rules/loomwork-worker.mdc');
    expect(rule.content).toContain('Reference: tdd');
    expect(rule.content).not.toContain('](references/');
  });

  it('AC1: Copilot gets copilot-instructions.md and one instructions file per skill', () => {
    const files = generate(['copilot']);
    const main = file(files, '.github/copilot-instructions.md');
    expect(main.content).toContain('AGENTS.md');
    expect(main.content).toContain(GENERATED_MARKER);
    for (const skill of SKILL_NAMES) {
      expect(main.content).toContain(skill);
      expect(main.content).toContain(`instructions/${skill}.instructions.md`);
      const instructions = file(files, `.github/instructions/${skill}.instructions.md`);
      const { frontmatter } = splitFrontmatter(instructions.content);
      expect(typeof frontmatter?.description).toBe('string');
      expect(frontmatter).not.toHaveProperty('applyTo');
      expect(firstBodyLine(instructions.content)).toContain(GENERATED_MARKER);
    }
  });

  it('AC1: shared paths are written once when several tools are selected', () => {
    const files = generate(['claude', 'codex', 'antigravity', 'cursor', 'copilot']);
    const all = paths(files);
    expect(new Set(all).size).toBe(all.length);
    expect(all.filter((p) => p === 'AGENTS.md')).toHaveLength(1);
  });

  it('AC1: no tools produces no files and generation does no I/O', () => {
    expect(generateAgentFiles({ tools: [], agentsMd: null, templateVars: VARS })).toEqual([]);
  });
});
