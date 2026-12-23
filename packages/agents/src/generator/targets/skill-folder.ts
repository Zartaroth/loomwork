import type { EmbeddedSkill } from '../../embedded/index.ts';
import { withHeader } from '../header.ts';
import type { GeneratedFile } from '../types.ts';

/** A skill in the Agent Skills layout: `<root>/<name>/SKILL.md` and `references/`. */
export function skillFolderFiles(root: string, skill: EmbeddedSkill): GeneratedFile[] {
  const source = `@loomwork/agents (skills/${skill.name})`;
  return [
    { path: `${root}/${skill.name}/SKILL.md`, content: withHeader(skill.skillMd, source) },
    ...skill.references.map((ref) => ({
      path: `${root}/${skill.name}/${ref.path}`,
      content: withHeader(ref.content, source),
    })),
  ];
}
