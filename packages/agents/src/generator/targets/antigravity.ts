import { listEmbeddedSkills } from '../../embedded/index.ts';
import { generatedHeader } from '../header.ts';
import { OUTPUT_PATHS } from '../paths.ts';
import type { GeneratedFile } from '../types.ts';
import { skillFolderFiles } from './skill-folder.ts';

/**
 * Antigravity reads `AGENTS.md` and `.agents/skills`. Gemini CLI reads `GEMINI.md`
 * by default, so that file imports `AGENTS.md`.
 */
export function antigravityFiles(): GeneratedFile[] {
  const geminiMd = `${generatedHeader('@loomwork/agents')}\n\n@AGENTS.md\n`;
  return [
    { path: OUTPUT_PATHS.geminiMd, content: geminiMd },
    ...listEmbeddedSkills().flatMap((skill) => skillFolderFiles(OUTPUT_PATHS.agentSkills, skill)),
  ];
}
