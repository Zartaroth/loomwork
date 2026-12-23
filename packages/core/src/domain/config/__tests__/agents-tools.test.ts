import { describe, expect, it } from 'vitest';
import { parseBacklogConfig, serializeBacklogConfig } from '../codec.ts';

const BASE = `schemaVersion: 4
project:
  name: Demo
  ticketPrefix: DM
  language: en
phases:
  - { id: 1, name: One, description: First }
statuses:
  - { id: backlog, column: Backlog, description: Waiting }
fields:
  types: [feature]
  areas: [core]
  sizes: [S]
  priorities: [media]
roles:
  owner: Owner
  orchestrator: Orchestrator
  worker: Worker
  system: System
roster:
  orchestrator: { tool: claude }
github: { owner: null, repo: null, projectNumber: null, projectId: null, fieldIds: {} }
`;

describe('AC3: optional agents.tools config field', () => {
  it('AC3: accepts a config without agents (no migration needed)', () => {
    expect(parseBacklogConfig(BASE).agents).toBeUndefined();
  });

  it('AC3: accepts agents.tools and round-trips it through the serializer', () => {
    const config = parseBacklogConfig(`${BASE}agents:\n  tools: [claude, cursor]\n`);
    expect(config.agents?.tools).toEqual(['claude', 'cursor']);
    expect(parseBacklogConfig(serializeBacklogConfig(config)).agents?.tools).toEqual([
      'claude',
      'cursor',
    ]);
  });

  it('AC3: rejects agents.tools that is not a list of strings', () => {
    expect(() => parseBacklogConfig(`${BASE}agents:\n  tools: claude\n`)).toThrow(/agents/);
    expect(() => parseBacklogConfig(`${BASE}agents:\n  unknown: 1\n`)).toThrow(/agents/);
  });
});
