import type { RosterConfig } from '@loomwork/core';
import { MANUAL_ENTRY, ROSTER_DEFAULTS, ROSTER_ROLES } from './defaults.ts';

export interface ProposeRosterInput {
  /** Selected tool names, in selection order. */
  readonly tools: readonly string[];
  /** The Owner's per-role edits; they win over the proposal. */
  readonly edits?: RosterConfig;
}

/**
 * A role takes its preferred tool when it is selected. Otherwise it takes the first selected
 * tool (tool default model), and `manual` when no tool is selected.
 */
export function proposeRoster(input: ProposeRosterInput): RosterConfig {
  const roster: RosterConfig = {};
  for (const role of ROSTER_ROLES) {
    const preferred = ROSTER_DEFAULTS[role];
    const firstTool = input.tools[0];
    const entry = input.tools.includes(preferred.tool)
      ? preferred
      : firstTool !== undefined
        ? { tool: firstTool }
        : MANUAL_ENTRY;
    roster[role] = { ...entry };
  }
  for (const [role, entry] of Object.entries(input.edits ?? {})) {
    roster[role] = { ...entry };
  }
  return roster;
}
