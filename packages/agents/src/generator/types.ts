export const AGENT_TOOLS = [
  'claude',
  'codex',
  'antigravity',
  'cursor',
  'copilot',
  'windsurf',
  'aider',
  'zed',
] as const;

/** A generation target. `gemini` is an alias of `antigravity` resolved before this point. */
export type AgentTool = (typeof AGENT_TOOLS)[number];

export interface GeneratedFile {
  /** Path relative to the repository root, `/`-separated. */
  readonly path: string;
  readonly content: string;
}
