import { listEmbeddedSkills } from '../../embedded/index.ts';
import { OUTPUT_PATHS } from '../paths.ts';
import type { GeneratedFile } from '../types.ts';
import { skillFolderFiles } from './skill-folder.ts';

/** Codex reads `AGENTS.md` and scans `.agents/skills` for repository skills. */
export function codexFiles(): GeneratedFile[] {
  return listEmbeddedSkills().flatMap((skill) => skillFolderFiles(OUTPUT_PATHS.agentSkills, skill));
}
