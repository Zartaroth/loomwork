import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
export const SKILLS_DIR = path.resolve(import.meta.dirname, '../../skills');
export const LESSONS_FILE = path.join(REPO_ROOT, 'docs/lessons.md');

export const SKILL_NAMES = [
  'loomwork-orchestrator',
  'loomwork-worker',
  'loomwork-owner-guide',
  'loomwork-init-docs',
  'loomwork-adopt',
] as const;

export function skillFile(skill: string): string {
  return path.join(SKILLS_DIR, skill, 'SKILL.md');
}

export function listSkillFolders(): string[] {
  return readdirSync(SKILLS_DIR)
    .filter((entry) => statSync(path.join(SKILLS_DIR, entry)).isDirectory())
    .sort();
}

/** Every Markdown file of a skill folder: `SKILL.md` and `references/**`. */
export function listSkillMarkdown(skill: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith('.md')) {
        out.push(full);
      }
    }
  };
  walk(path.join(SKILLS_DIR, skill));
  return out.sort();
}

export function read(file: string): string {
  return readFileSync(file, 'utf8');
}
