import { describe, expect, it } from 'vitest';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { parseBacklogConfig, serializeBacklogConfig } from '../codec.ts';

function baseConfig(): Record<string, unknown> {
  return {
    schemaVersion: 4,
    project: { name: 'demo', ticketPrefix: 'DM', language: 'en' },
    phases: [{ id: 0, name: 'Base', description: 'Base phase.' }],
    statuses: [{ id: 'backlog', column: 'Backlog', description: 'Backlog' }],
    fields: {
      types: ['feature'],
      areas: ['core'],
      sizes: ['S', 'M'],
      priorities: ['alta'],
    },
    roles: { owner: 'Owner', orchestrator: 'Orchestrator', worker: 'Worker', system: 'System' },
    roster: {
      orchestrator: { tool: 'claude', model: 'claude-opus-5-5' },
      builder: { tool: 'antigravity', model: 'gemini-4-hydrogen-high' },
    },
    github: { owner: null, repo: null, projectNumber: null, projectId: null, fieldIds: {} },
    orca: {},
  };
}

function yamlOf(config: Record<string, unknown>): string {
  return stringifyYaml(config, { lineWidth: 0, sortMapEntries: false });
}

describe('AC5: a loomwork.yaml without the new keys', () => {
  it('AC5: loads, has no workflow or fallback, and is rewritten byte for byte', () => {
    const raw = yamlOf(baseConfig());
    const config = parseBacklogConfig(raw);
    expect(config.workflow).toBeUndefined();
    expect(config.roster.builder?.fallback).toBeUndefined();
    expect(serializeBacklogConfig(config)).toBe(raw);
  });
});

describe('roster.<role>.fallback', () => {
  it('keeps an ordered list of substitutes and writes it back after the entry fields', () => {
    const object = baseConfig();
    object.roster = {
      orchestrator: { tool: 'claude' },
      builder: {
        tool: 'antigravity',
        model: 'gemini-4-hydrogen-high',
        fallback: [{ tool: 'codex', model: 'gpt-5.5', effort: 'high' }, { tool: 'claude' }],
      },
    };
    const config = parseBacklogConfig(yamlOf(object));
    expect(config.roster.builder?.fallback).toEqual([
      { tool: 'codex', model: 'gpt-5.5', effort: 'high' },
      { tool: 'claude' },
    ]);
    const written = parseYaml(serializeBacklogConfig(config)) as {
      roster: { builder: Record<string, unknown> };
    };
    expect(Object.keys(written.roster.builder)).toEqual(['tool', 'model', 'fallback']);
    expect(serializeBacklogConfig(config)).toBe(yamlOf(object));
  });

  it('refuses an entry without a tool and unknown keys in an entry', () => {
    const noTool = baseConfig();
    noTool.roster = { orchestrator: { tool: 'claude', fallback: [{ model: 'x' }] } };
    expect(() => parseBacklogConfig(yamlOf(noTool))).toThrow(/tool/);
    const extra = baseConfig();
    extra.roster = {
      orchestrator: { tool: 'claude', fallback: [{ tool: 'codex', color: 'red' }] },
    };
    expect(() => parseBacklogConfig(yamlOf(extra))).toThrow();
  });
});

describe('workflow.merge', () => {
  it('accepts owner and orchestrator and writes the key back', () => {
    for (const merge of ['owner', 'orchestrator']) {
      const object = { ...baseConfig(), workflow: { merge } };
      const config = parseBacklogConfig(yamlOf(object));
      expect(config.workflow?.merge).toBe(merge);
      expect(serializeBacklogConfig(config)).toBe(yamlOf(object));
    }
  });

  it('refuses any other value', () => {
    const object = { ...baseConfig(), workflow: { merge: 'worker' } };
    expect(() => parseBacklogConfig(yamlOf(object))).toThrow(/merge/);
  });
});
