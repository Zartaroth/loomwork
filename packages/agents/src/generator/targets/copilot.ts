import { listEmbeddedSkills } from '../../embedded/index.ts';
import { generatedHeader, withHeader } from '../header.ts';
import { OUTPUT_PATHS, prefixedName } from '../paths.ts';
import type { GeneratedFile } from '../types.ts';
import { frontmatterBlock, inlineReferences } from './inline-references.ts';

const INSTRUCTIONS_DIR = OUTPUT_PATHS.copilotInstructions.replace(/^\.github\//, '');

function instructionsName(skillName: string): string {
  return `${prefixedName(skillName)}.instructions.md`;
}

function mainInstructions(): string {
  const skills = listEmbeddedSkills()
    .map(
      (skill) =>
        `- [\`${skill.name}\`](${INSTRUCTIONS_DIR}/${instructionsName(skill.name)}): ${skill.description}`,
    )
    .join('\n');
  return [
    generatedHeader('@loomwork/agents'),
    '',
    '# Loomwork instructions for Copilot',
    '',
    'The working rules of this repository are in [AGENTS.md](../AGENTS.md). Read it first.',
    '',
    'Loomwork skills, each loaded only when its description matches the task:',
    '',
    skills,
    '',
  ].join('\n');
}

/**
 * GitHub Copilot: an always-on `copilot-instructions.md` pointing to `AGENTS.md` and
 * listing the skills, plus one description-only instructions file per skill (no
 * `applyTo`, so it is not applied to every request).
 */
export function copilotFiles(): GeneratedFile[] {
  const perSkill = listEmbeddedSkills().map((skill) => ({
    path: `${OUTPUT_PATHS.copilotInstructions}/${instructionsName(skill.name)}`,
    content: withHeader(
      `${frontmatterBlock({ description: skill.description })}\n${inlineReferences(skill)}`,
      `@loomwork/agents (skills/${skill.name})`,
    ),
  }));
  return [{ path: OUTPUT_PATHS.copilotMain, content: mainInstructions() }, ...perSkill];
}
