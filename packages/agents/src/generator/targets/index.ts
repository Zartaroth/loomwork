import type { AgentTool, GeneratedFile } from '../types.ts';
import { antigravityFiles } from './antigravity.ts';
import { claudeFiles } from './claude.ts';
import { codexFiles } from './codex.ts';
import { copilotFiles } from './copilot.ts';
import { cursorFiles } from './cursor.ts';

const TARGETS: Readonly<Record<AgentTool, () => GeneratedFile[]>> = {
  claude: claudeFiles,
  codex: codexFiles,
  antigravity: antigravityFiles,
  cursor: cursorFiles,
  copilot: copilotFiles,
};

export function targetFiles(tool: AgentTool): GeneratedFile[] {
  return TARGETS[tool]();
}
