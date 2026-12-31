import { BacklogError } from '../shared/index.ts';
import type { BacklogConfig } from './types.ts';

/**
 * The tools a roster entry can name: the targets `loomwork agents sync` generates files for
 * (`gemini` is an alias of `antigravity`), plus `manual` for a role with no AI tool.
 * `@loomwork/agents` keeps the same list; a CLI test checks that the two agree.
 */
export const KNOWN_ROSTER_TOOLS: readonly string[] = [
  'claude',
  'codex',
  'antigravity',
  'gemini',
  'cursor',
  'copilot',
  'windsurf',
  'aider',
  'zed',
  'manual',
];

export function isKnownRosterTool(tool: string): boolean {
  return KNOWN_ROSTER_TOOLS.includes(tool.trim().toLowerCase());
}

/** What a `config set` key can change in the roster: the tool of a role, its substitutes, or both. */
interface RosterKeyTouch {
  readonly roles: string[];
  readonly tool: boolean;
  readonly fallback: boolean;
}

/** `roster`, `roster.<role>`, `roster.<role>.tool` and `roster.<role>.fallback`. */
function rosterKeyTouch(config: BacklogConfig, segments: readonly string[]): RosterKeyTouch {
  const [head, role, leaf, ...rest] = segments;
  const none = { roles: [], tool: false, fallback: false };
  if (
    head !== 'roster' ||
    rest.length > 0 ||
    (leaf !== undefined && !['tool', 'fallback'].includes(leaf))
  ) {
    return none;
  }
  return {
    roles: role === undefined ? Object.keys(config.roster) : [role],
    tool: leaf !== 'fallback',
    fallback: leaf !== 'tool',
  };
}

/**
 * Refuses a roster tool that no target knows, in the roles that `segments` (a split `config set`
 * key) changes: the tool of the role and the tools of its substitutes. Files that already hold
 * an unknown tool still load: only a write is checked.
 */
export function assertKnownRosterTools(config: BacklogConfig, segments: readonly string[]): void {
  const touch = rosterKeyTouch(config, segments);
  for (const role of touch.roles) {
    const entry = config.roster[role];
    const tools = [
      ...(touch.tool && entry?.tool !== undefined ? [entry.tool] : []),
      ...(touch.fallback ? (entry?.fallback ?? []).map((item) => item.tool) : []),
    ];
    for (const tool of tools) {
      if (!isKnownRosterTool(tool)) {
        throw new BacklogError(
          'VALIDATION_ERROR',
          `Unknown tool "${tool}" for the roster role "${role}". Known tools: ${KNOWN_ROSTER_TOOLS.join(', ')}.`,
        );
      }
    }
  }
}
