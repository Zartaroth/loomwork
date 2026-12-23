import { listEmbeddedSkills } from '../../embedded/index.ts';
import { withHeader } from '../header.ts';
import { OUTPUT_PATHS } from '../paths.ts';
import type { GeneratedFile } from '../types.ts';
import { skillFolderFiles } from './skill-folder.ts';

/**
 * Zed uses the first project instruction file it finds (`.rules` before `AGENTS.md`), so a
 * `.rules` file would hide `AGENTS.md`. It therefore carries the same content as `AGENTS.md`.
 * Zed also reads project skills from `.agents/skills`, the folder Codex uses.
 */
export function zedFiles(agentsMd: string): GeneratedFile[] {
  return [
    { path: OUTPUT_PATHS.zedRules, content: withHeader(agentsMd, 'AGENTS.md') },
    ...listEmbeddedSkills().flatMap((skill) => skillFolderFiles(OUTPUT_PATHS.agentSkills, skill)),
  ];
}
