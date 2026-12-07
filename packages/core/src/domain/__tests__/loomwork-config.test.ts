import { describe, expect, it } from 'vitest';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { parseBacklogConfig, serializeBacklogConfig } from '../codec.ts';
import { BacklogError } from '../errors.ts';

function validLoomworkV1Object(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    project: {
      name: 'loomwork',
      ticketPrefix: 'LW',
      language: 'en',
    },
    phases: [{ id: 0, name: 'Foundation', description: 'Base phase.' }],
    statuses: [
      { id: 'propuesta', column: 'Propuestas', description: 'Propuesta' },
      { id: 'backlog', column: 'Backlog', description: 'Backlog' },
      { id: 'listo', column: 'Listo', description: 'Listo' },
      { id: 'en-curso', column: 'En curso', description: 'En curso' },
      { id: 'bloqueado', column: 'Bloqueado', description: 'Bloqueado' },
      { id: 'en-revision', column: 'En revisión', description: 'En revisión' },
      { id: 'hecho', column: 'Hecho', description: 'Hecho' },
      { id: 'descartado', column: 'Descartado', description: 'Descartado' },
    ],
    fields: {
      types: ['feature', 'bug', 'fix', 'chore', 'docs', 'spike'],
      areas: ['core', 'docs', 'repo'],
      agents: ['agy', 'sonnet', 'haiku', 'opus', 'titular'],
      sizes: ['S', 'M', 'L', 'XL'],
      priorities: ['alta', 'media', 'baja'],
    },
    roles: {
      titular: 'Owner',
      opus: 'Orchestrator',
      worker: 'Worker',
      sistema: 'System',
    },
    roster: {
      orchestrator: { tool: 'claude', model: 'claude-opus-5-5' },
      builder: { tool: 'antigravity', model: 'gemini-4-hydrogen-high' },
      solver: { tool: 'claude', model: 'claude-sonnet-5-5', effort: 'medium' },
      runner: { tool: 'claude', model: 'claude-haiku-5-5', effort: 'low' },
    },
    github: {
      owner: null,
      repo: null,
      projectNumber: null,
      projectId: null,
      fieldIds: {},
    },
    orca: {},
    wip: { maxInProgress: 4 },
    dor: { requiredSections: ['objective', 'context'] },
    tdd: { requireRedCommit: true },
  };
}

describe('AC1: loomwork.yaml schema v1 validation', () => {
  it('validates a v1 loomwork.yaml with roster, language, orca, and reserved sections', () => {
    const raw = stringifyYaml(validLoomworkV1Object());
    const parsed = parseBacklogConfig(raw);
    const reparsed = parseBacklogConfig(serializeBacklogConfig(parsed));

    expect(reparsed).toEqual(parsed);
    const asRecord = parsed as unknown as Record<string, unknown>;
    expect(asRecord.schemaVersion).toBe(1);
    expect(asRecord.orca).toEqual({});
    expect(asRecord.wip).toEqual({ maxInProgress: 4 });
    expect(asRecord.dor).toEqual({ requiredSections: ['objective', 'context'] });
    expect(asRecord.tdd).toEqual({ requireRedCommit: true });

    const serializedObj = parseYaml(serializeBacklogConfig(parsed)) as Record<string, unknown>;
    expect(serializedObj.schemaVersion).toBe(1);
    expect((serializedObj.project as Record<string, unknown>).language).toBe('en');
    expect((serializedObj.roster as Record<string, unknown>).builder).toEqual({
      tool: 'antigravity',
      model: 'gemini-4-hydrogen-high',
    });
  });

  it('defaults project.language to "en" when omitted and rejects non-BCP-47 values', () => {
    const omitted = validLoomworkV1Object();
    delete (omitted.project as Record<string, unknown>).language;
    const parsed = parseBacklogConfig(stringifyYaml(omitted)) as unknown as {
      project: { language: string };
    };
    expect(parsed.project.language).toBe('en');

    const bad = validLoomworkV1Object();
    (bad.project as Record<string, unknown>).language = 'english language';
    expect(() => parseBacklogConfig(stringifyYaml(bad))).toThrowError(/language/i);
  });

  it('rejects an unknown top-level key naming the field', () => {
    const invalid = { ...validLoomworkV1Object(), unexpectedSection: { foo: 1 } };
    expect(() => parseBacklogConfig(stringifyYaml(invalid))).toThrowError(BacklogError);
    expect(() => parseBacklogConfig(stringifyYaml(invalid))).toThrowError(/unexpectedSection/);
  });

  it('rejects a roster entry without tool naming the field', () => {
    const invalid = validLoomworkV1Object();
    const roster = invalid.roster as Record<string, Record<string, unknown>>;
    roster.builder = { model: 'gemini-4-hydrogen-high' };

    expect(() => parseBacklogConfig(stringifyYaml(invalid))).toThrowError(BacklogError);
    expect(() => parseBacklogConfig(stringifyYaml(invalid))).toThrowError(/tool/);
  });

  it('rejects reserved sections or orca when they are not plain objects', () => {
    for (const field of ['orca', 'wip', 'dor', 'tdd'] as const) {
      for (const badValue of ['not-an-object', 42, ['a']]) {
        const invalid = { ...validLoomworkV1Object(), [field]: badValue };
        expect(
          () => parseBacklogConfig(stringifyYaml(invalid)),
          `${field}=${String(badValue)}`,
        ).toThrowError(BacklogError);
      }
    }
  });
});
