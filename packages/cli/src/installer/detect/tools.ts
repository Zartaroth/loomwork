import path from 'node:path';
import type { AgentTool } from '@loomwork/agents';
import type { DetectEnv } from './env.ts';
import type { DetectedTool } from './types.ts';

interface ToolProbe {
  readonly tool: AgentTool;
  readonly binaries: readonly string[];
  /** Config folders: `~/` for the home folder, otherwise relative to the repository. */
  readonly folders: readonly string[];
}

const PROBES: readonly ToolProbe[] = [
  { tool: 'claude', binaries: ['claude'], folders: ['~/.claude'] },
  { tool: 'codex', binaries: ['codex'], folders: ['~/.codex'] },
  { tool: 'antigravity', binaries: ['agy', 'antigravity', 'gemini'], folders: ['~/.gemini'] },
  { tool: 'cursor', binaries: ['cursor'], folders: ['.cursor'] },
  { tool: 'windsurf', binaries: ['windsurf'], folders: ['~/.codeium/windsurf', '.windsurf'] },
  { tool: 'aider', binaries: ['aider'], folders: ['~/.aider.conf.yml', '.aider.conf.yml'] },
  { tool: 'zed', binaries: ['zed', 'zeditor'], folders: ['~/.config/zed'] },
];

function resolveFolder(folder: string, env: DetectEnv): string {
  return folder.startsWith('~/')
    ? path.join(env.homeDir, folder.slice(2))
    : path.join(env.root, folder);
}

/** AI tools found by binary on PATH or by their config folder. */
export function detectTools(env: DetectEnv): DetectedTool[] {
  const found: DetectedTool[] = [];
  for (const probe of PROBES) {
    if (probe.binaries.some((binary) => env.which(binary) !== null)) {
      found.push({ tool: probe.tool, via: 'binary' });
    } else if (probe.folders.some((folder) => env.exists(resolveFolder(folder, env)))) {
      found.push({ tool: probe.tool, via: 'config' });
    }
  }
  return found;
}
