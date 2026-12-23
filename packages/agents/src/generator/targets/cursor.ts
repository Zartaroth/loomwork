import { listEmbeddedSkills } from '../../embedded/index.ts';
import { withHeader } from '../header.ts';
import { OUTPUT_PATHS, prefixedName } from '../paths.ts';
import type { GeneratedFile } from '../types.ts';
import { frontmatterBlock, inlineReferences } from './inline-references.ts';

/** Cursor: one on-demand `.mdc` rule per skill, references inlined. */
export function cursorFiles(): GeneratedFile[] {
  return listEmbeddedSkills().map((skill) => {
    const rule = `${frontmatterBlock({ description: skill.description, alwaysApply: false })}\n${inlineReferences(skill)}`;
    return {
      path: `${OUTPUT_PATHS.cursorRules}/${prefixedName(skill.name)}.mdc`,
      content: withHeader(rule, `@loomwork/agents (skills/${skill.name})`),
    };
  });
}
