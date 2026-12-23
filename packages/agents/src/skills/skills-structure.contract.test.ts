import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { listSkillFolders, read, skillFile, SKILL_NAMES } from '../testing/paths.ts';

function frontmatter(file: string): Record<string, unknown> {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(read(file));
  expect(match, `${file} starts with YAML frontmatter`).not.toBeNull();
  return parse(match?.[1] ?? '') as Record<string, unknown>;
}

function sentenceCount(text: string): number {
  return text.split(/[.!?](?:\s|$)/).filter((part) => part.trim() !== '').length;
}

describe('skill structure', () => {
  it('AC1: the five skill folders exist with a valid name and a 1-2 sentence description saying when to load', () => {
    expect(listSkillFolders()).toEqual([...SKILL_NAMES].sort());
    for (const skill of SKILL_NAMES) {
      const data = frontmatter(skillFile(skill));
      expect(data.name, `${skill} name`).toBe(skill);
      const description = String(data.description ?? '');
      expect(sentenceCount(description), `${skill} description sentences`).toBeGreaterThanOrEqual(
        1,
      );
      expect(sentenceCount(description), `${skill} description sentences`).toBeLessThanOrEqual(2);
      expect(description, `${skill} description says when`).toMatch(/\bwhen\b/i);
    }
  });
});
