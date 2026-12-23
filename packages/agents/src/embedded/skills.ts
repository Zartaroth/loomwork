import { parse as parseYaml } from 'yaml';
import { SKILL_SOURCES } from './skills.generated.ts';

export interface EmbeddedReference {
  /** Path inside the skill folder, for example `references/tdd.md`. */
  readonly path: string;
  /** File name without extension, for example `tdd`. */
  readonly name: string;
  readonly content: string;
}

export interface EmbeddedSkill {
  readonly name: string;
  readonly description: string;
  /** The whole `SKILL.md`, frontmatter included. */
  readonly skillMd: string;
  /** `SKILL.md` without its frontmatter. */
  readonly body: string;
  readonly references: readonly EmbeddedReference[];
}

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n/;

function parseSkill(name: string, files: Readonly<Record<string, string>>): EmbeddedSkill {
  const skillMd = files['SKILL.md'];
  if (skillMd === undefined) {
    throw new Error(`Embedded skill ${name} has no SKILL.md; run the agents build.`);
  }
  const match = FRONTMATTER.exec(skillMd);
  const meta: unknown = match === null ? {} : parseYaml(match[1] ?? '');
  const description = (meta as { description?: unknown }).description;
  if (typeof description !== 'string') {
    throw new Error(`Embedded skill ${name} has no description in its frontmatter.`);
  }
  const references = Object.keys(files)
    .filter((file) => file !== 'SKILL.md')
    .sort()
    .map((file) => ({
      path: file,
      name: file.replace(/^.*\//, '').replace(/\.md$/, ''),
      content: files[file] ?? '',
    }));
  return {
    name,
    description,
    skillMd,
    body: match === null ? skillMd : skillMd.slice(match[0].length),
    references,
  };
}

/** The skills compiled from `skills/**`, sorted by name. No file reads at runtime. */
export function listEmbeddedSkills(): readonly EmbeddedSkill[] {
  return Object.keys(SKILL_SOURCES)
    .sort()
    .map((name) => parseSkill(name, SKILL_SOURCES[name] ?? {}));
}
