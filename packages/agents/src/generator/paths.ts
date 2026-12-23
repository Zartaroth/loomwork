/**
 * Every output path of the generator, in one table. Targets build their file
 * names from here; the sync engine scans `GENERATED_DIRECTORIES` and
 * `GENERATED_FILES` to find stale generated files.
 */
export const OUTPUT_PATHS = {
  agentsMd: 'AGENTS.md',
  claudeMd: 'CLAUDE.md',
  geminiMd: 'GEMINI.md',
  /** Claude Code project skills. */
  claudeSkills: '.claude/skills',
  /** Open Agent Skills path read by Codex and Antigravity/Gemini CLI. */
  agentSkills: '.agents/skills',
  cursorRules: '.cursor/rules',
  copilotMain: '.github/copilot-instructions.md',
  copilotInstructions: '.github/instructions',
} as const;

/** Directories whose files may be generated (scanned for stale files). */
export const GENERATED_DIRECTORIES: readonly string[] = [
  OUTPUT_PATHS.claudeSkills,
  OUTPUT_PATHS.agentSkills,
  OUTPUT_PATHS.cursorRules,
  OUTPUT_PATHS.copilotInstructions,
];

/** Single files that may be generated. `AGENTS.md` is never in this list: it is the project's. */
export const GENERATED_FILES: readonly string[] = [
  OUTPUT_PATHS.claudeMd,
  OUTPUT_PATHS.geminiMd,
  OUTPUT_PATHS.copilotMain,
];

/** Skill names already start with `loomwork-`; rules and instruction files keep one prefix. */
export function prefixedName(skillName: string): string {
  return skillName.startsWith('loomwork-') ? skillName : `loomwork-${skillName}`;
}
