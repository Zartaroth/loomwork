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

/** The roles a `config set` key can change the tool of: `roster`, `roster.<role>`, `roster.<role>.tool`. */
function rosterRolesTouchedBy(config: BacklogConfig, segments: readonly string[]): string[] {
  const [head, role, leaf, ...rest] = segments;
  if (head !== 'roster' || rest.length > 0 || (leaf !== undefined && leaf !== 'tool')) {
    return [];
  }
  return role === undefined ? Object.keys(config.roster) : [role];
}

/**
 * Refuses a roster tool that no target knows, for the roles that `segments` (a split `config set`
 * key) changes. Files that already hold an unknown tool still load: only a write is checked.
 */
export function assertKnownRosterTools(config: BacklogConfig, segments: readonly string[]): void {
  for (const role of rosterRolesTouchedBy(config, segments)) {
    const tool = config.roster[role]?.tool;
    if (tool !== undefined && !isKnownRosterTool(tool)) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Unknown tool "${tool}" for the roster role "${role}". Known tools: ${KNOWN_ROSTER_TOOLS.join(', ')}.`,
      );
    }
  }
}
