import { describe, expect, it } from 'vitest';
import { ROSTER_DEFAULTS, proposeRoster } from '../index.ts';

describe('AC5: roster proposal', () => {
  it('AC5: comes from the defaults table for the selected tools', () => {
    const roster = proposeRoster({ tools: ['claude', 'antigravity'] });
    expect(roster).toEqual({
      orchestrator: ROSTER_DEFAULTS.orchestrator,
      builder: ROSTER_DEFAULTS.builder,
      solver: ROSTER_DEFAULTS.solver,
      runner: ROSTER_DEFAULTS.runner,
    });
    expect(roster.orchestrator?.tool).toBe('claude');
    expect(roster.builder?.tool).toBe('antigravity');
  });

  it('AC5: falls back to a selected tool without inventing a model, then to manual', () => {
    const codexOnly = proposeRoster({ tools: ['codex'] });
    for (const role of ['orchestrator', 'builder', 'solver', 'runner']) {
      expect(codexOnly[role]).toEqual({ tool: 'codex' });
    }
    expect(proposeRoster({ tools: [] }).solver).toEqual({ tool: 'manual' });
  });

  it('AC5: honours the Owner edits over the proposal', () => {
    const roster = proposeRoster({
      tools: ['claude'],
      edits: { builder: { tool: 'codex' }, runner: { tool: 'claude', model: 'my-model' } },
    });
    expect(roster.builder).toEqual({ tool: 'codex' });
    expect(roster.runner).toEqual({ tool: 'claude', model: 'my-model' });
    expect(roster.orchestrator?.tool).toBe('claude');
  });
});
