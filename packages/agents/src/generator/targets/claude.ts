import { listEmbeddedSkills } from '../../embedded/index.ts';
import { generatedHeader } from '../header.ts';
import { OUTPUT_PATHS } from '../paths.ts';
import type { GeneratedFile } from '../types.ts';
import { skillFolderFiles } from './skill-folder.ts';

/** Claude Code: `CLAUDE.md` importing `AGENTS.md`, plus `.claude/skills/<name>/`. */
export function claudeFiles(): GeneratedFile[] {
  const claudeMd = `${generatedHeader('@loomwork/agents')}\n\n@AGENTS.md\n`;
  return [
    { path: OUTPUT_PATHS.claudeMd, content: claudeMd },
    ...listEmbeddedSkills().flatMap((skill) => skillFolderFiles(OUTPUT_PATHS.claudeSkills, skill)),
  ];
}
