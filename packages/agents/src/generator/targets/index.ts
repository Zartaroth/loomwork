import type { AgentTool, GeneratedFile } from '../types.ts';
import { aiderFiles } from './aider.ts';
import { antigravityFiles } from './antigravity.ts';
import { claudeFiles } from './claude.ts';
import { codexFiles } from './codex.ts';
import { copilotFiles } from './copilot.ts';
import { cursorFiles } from './cursor.ts';
import { windsurfFiles } from './windsurf.ts';
import { zedFiles } from './zed.ts';

/** What some targets need besides the skills: files the project may already own. */
export interface TargetContext {
  /** The final `AGENTS.md` content (with the Loomwork block applied). */
  readonly agentsMd: string;
  /** Current `.aider.conf.yml`, or `null` when there is none. */
  readonly aiderConfig: string | null;
}

const TARGETS: Readonly<Record<AgentTool, (context: TargetContext) => GeneratedFile[]>> = {
  claude: claudeFiles,
  codex: codexFiles,
  antigravity: antigravityFiles,
  cursor: cursorFiles,
  copilot: copilotFiles,
  windsurf: windsurfFiles,
  aider: (context) => aiderFiles(context.aiderConfig),
  zed: (context) => zedFiles(context.agentsMd),
};

export function targetFiles(tool: AgentTool, context: TargetContext): GeneratedFile[] {
  return TARGETS[tool](context);
}
