import { listEmbeddedSkills } from '../../embedded/index.ts';
import { withHeader } from '../header.ts';
import { OUTPUT_PATHS, prefixedName } from '../paths.ts';
import type { GeneratedFile } from '../types.ts';
import { frontmatterBlock, inlineReferences } from './inline-references.ts';

/** A link to the whole `references/` folder points nowhere once references are inlined. */
const FOLDER_LINK = /\[([^\]]+)\]\(references\/\)/g;

/**
 * Windsurf reads `AGENTS.md` natively. Each skill becomes a workspace rule that Cascade
 * loads when its description matches (`trigger: model_decision`), references inlined.
 */
export function windsurfFiles(): GeneratedFile[] {
  return listEmbeddedSkills().map((skill) => {
    const rule = `${frontmatterBlock({ trigger: 'model_decision', description: skill.description })}\n${inlineReferences(skill).replace(FOLDER_LINK, '$1')}`;
    return {
      path: `${OUTPUT_PATHS.windsurfRules}/${prefixedName(skill.name)}.md`,
      content: withHeader(rule, `@loomwork/agents (skills/${skill.name})`),
    };
  });
}
