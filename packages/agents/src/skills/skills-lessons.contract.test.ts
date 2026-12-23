import { describe, expect, it } from 'vitest';
import { LESSONS_FILE, read, skillFile, type SKILL_NAMES } from '../testing/paths.ts';

/** Lesson number → the skill that enforces it and a pattern its instruction must match. */
const EXPECTED: Record<number, { skill: (typeof SKILL_NAMES)[number]; pattern: RegExp }> = {
  2: { skill: 'loomwork-worker', pattern: /`-dev`.*\bid\b|\bid\b.*`-dev`/i },
  7: { skill: 'loomwork-orchestrator', pattern: /never push[^\n]*merged/i },
  11: { skill: 'loomwork-orchestrator', pattern: /dependencies afterwards/i },
  12: { skill: 'loomwork-worker', pattern: /install[^\n]*dependencies|dependencies[^\n]*install/i },
  13: { skill: 'loomwork-orchestrator', pattern: /next ticket/i },
  15: { skill: 'loomwork-worker', pattern: /temporary repo/i },
  18: {
    skill: 'loomwork-worker',
    pattern: /loomwork upgrade[\s\S]*Owner\/Orchestrator only[\s\S]*script file/i,
  },
};

function lessonsEnforcedBySkills(): number[] {
  return read(LESSONS_FILE)
    .split('\n')
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .filter((cells) => /^\d+$/.test(cells[1] ?? '') && /skill/i.test(cells[4] ?? ''))
    .map((cells) => Number(cells[1]));
}

describe('lessons in skills', () => {
  it('AC4: every lesson enforced in a skill has a matching instruction in that skill', () => {
    expect(lessonsEnforcedBySkills()).toEqual(Object.keys(EXPECTED).map(Number));
    for (const [lesson, { skill, pattern }] of Object.entries(EXPECTED)) {
      expect(read(skillFile(skill)), `lesson ${lesson} in ${skill}`).toMatch(pattern);
    }
  });
});
