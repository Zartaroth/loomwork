import {
  BacklogError,
  KNOWN_ROSTER_TOOLS,
  type BacklogConfig,
  type RosterEntry,
} from '@loomwork/core';

export const ORCHESTRATOR_ROLE = 'orchestrator';

/** The roster entry of `role`, or an error that lists the roles the project has. */
export function rosterEntryOf(config: BacklogConfig, role: string): RosterEntry {
  const entry = config.roster[role];
  if (entry === undefined) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `The roster has no role "${role}". Roles: ${Object.keys(config.roster).join(', ')}.`,
    );
  }
  return entry;
}

/** The AI of the orchestrator changes with a handover, never with a command that skips the old one. */
export function assertNotOrchestrator(role: string): void {
  if (role === ORCHESTRATOR_ROLE) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      'The orchestrator is not changed with `roster set`: use `loomwork handover <tool>`, so the new AI receives the state of the work and the old one stops acting.',
    );
  }
}

/** `tool` is already normalized (trimmed, lower case). */
export function assertKnownTool(tool: string, role: string): void {
  if (!KNOWN_ROSTER_TOOLS.includes(tool)) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Unknown tool "${tool}" for the roster role "${role}". Known tools: ${KNOWN_ROSTER_TOOLS.join(', ')}.`,
    );
  }
}
