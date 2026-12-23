import type { RosterConfig } from '@loomwork/core';

/** The four roles the installer proposes. The single table to edit when models change. */
export const ROSTER_ROLES = ['orchestrator', 'builder', 'solver', 'runner'] as const;
export type RosterRole = (typeof ROSTER_ROLES)[number];

/**
 * Preferred tool and model per role (the repo's own roster). A tool without a `model` here uses
 * the tool's own default: other tools never get an invented model id.
 */
export const ROSTER_DEFAULTS: Readonly<Record<RosterRole, RosterConfig[string]>> = {
  orchestrator: { tool: 'claude', model: 'claude-opus-5-5' },
  builder: { tool: 'antigravity', model: 'gemini-4-hydrogen-high' },
  solver: { tool: 'claude', model: 'claude-sonnet-5-5' },
  runner: { tool: 'claude', model: 'claude-haiku-5-5' },
};

/** Roster value for a project with no AI tool selected. */
export const MANUAL_ENTRY = { tool: 'manual' } as const;
