import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { listSkillMarkdown, read, skillFile, SKILL_NAMES } from '../testing/paths.ts';

const MAX_SKILL_LINES = 150;
const MIGRATION_REFERENCE = 'migrating-from-fivold.md';
const FORBIDDEN = [/fivold/i, /\bLW-/, /pnpm lw/, /\.backlog\//];
const LINK = /\[[^\]]*\]\(([^)\s]+)\)/g;

function relativeLinks(markdown: string): string[] {
  return [...markdown.matchAll(LINK)]
    .map((match) => match[1] ?? '')
    .filter((target) => !/^([a-z]+:|#)/i.test(target))
    .map((target) => target.split('#')[0] ?? '');
}

describe('skill hygiene', () => {
  it('AC3: each SKILL.md has at most 150 lines', () => {
    for (const skill of SKILL_NAMES) {
      const lines = read(skillFile(skill)).replace(/\n$/, '').split('\n').length;
      expect(lines, skill).toBeLessThanOrEqual(MAX_SKILL_LINES);
    }
  });

  it('AC3: every relative link resolves to a file', () => {
    for (const skill of SKILL_NAMES) {
      for (const file of listSkillMarkdown(skill)) {
        for (const target of relativeLinks(read(file))) {
          expect(existsSync(path.resolve(path.dirname(file), target)), `${file} -> ${target}`).toBe(
            true,
          );
        }
      }
    }
  });

  it('AC3: no project-specific name appears outside the Fivold migration reference', () => {
    for (const skill of SKILL_NAMES) {
      for (const file of listSkillMarkdown(skill)) {
        if (path.basename(file) === MIGRATION_REFERENCE) {
          continue;
        }
        const text = read(file);
        for (const pattern of FORBIDDEN) {
          expect(text, `${file} matches ${String(pattern)}`).not.toMatch(pattern);
        }
      }
    }
  });
});
