import { AGENT_TOOLS, type AgentTool } from '../generator/index.ts';

/** Tool names (as written in the roster or `agents.tools`) mapped to a target. */
const TOOL_ALIASES: Readonly<Record<string, AgentTool>> = {
  claude: 'claude',
  codex: 'codex',
  antigravity: 'antigravity',
  gemini: 'antigravity',
  cursor: 'cursor',
  copilot: 'copilot',
  windsurf: 'windsurf',
  aider: 'aider',
  zed: 'zed',
};

/** Roster values that mean "no AI tool"; they have no target and are not reported. */
const NO_TARGET = new Set(['manual']);

export interface ResolveToolsInput {
  /** `roster.<role>.tool` values. */
  readonly rosterTools: readonly string[];
  /** `agents.tools` from `loomwork.yaml`: extra tools beyond the roster. */
  readonly configTools?: readonly string[] | null;
  /** `--tools` flag. Overrides both. */
  readonly flagTools?: readonly string[] | null;
}

export interface ResolvedTools {
  readonly tools: readonly AgentTool[];
  /** Names that map to no target; skipped. */
  readonly unknown: readonly string[];
}

/**
 * `--tools` alone when given; otherwise the roster tools plus `agents.tools`.
 * Distinct targets in the canonical order.
 */
export function resolveTools(input: ResolveToolsInput): ResolvedTools {
  const requested = input.flagTools ?? [...input.rosterTools, ...(input.configTools ?? [])];
  const targets = new Set<AgentTool>();
  const unknown: string[] = [];
  for (const raw of requested) {
    const name = raw.trim().toLowerCase();
    const target = TOOL_ALIASES[name];
    if (target !== undefined) {
      targets.add(target);
    } else if (!NO_TARGET.has(name) && name !== '' && !unknown.includes(raw.trim())) {
      unknown.push(raw.trim());
    }
  }
  return { tools: AGENT_TOOLS.filter((tool) => targets.has(tool)), unknown };
}
