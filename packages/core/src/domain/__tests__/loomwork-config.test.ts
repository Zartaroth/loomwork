import { describe, expect, it } from 'vitest';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { parseBacklogConfig, serializeBacklogConfig } from '../codec.ts';
import { BacklogError } from '../errors.ts';

import { BacklogConfigV1Schema, BacklogConfigV2Schema } from '../schema.ts';

function validLoomworkV3Object(): Record<string, unknown> {
  return {
    schemaVersion: 3,
    project: {
      name: 'loomwork',
      ticketPrefix: 'LW',
      language: 'en',
    },
    phases: [{ id: 0, name: 'Foundation', description: 'Base phase.' }],
    statuses: [
      { id: 'proposed', column: 'Proposed', description: 'Proposed' },
      { id: 'backlog', column: 'Backlog', description: 'Backlog' },
      { id: 'ready', column: 'Ready', description: 'Ready' },
      { id: 'planning', column: 'Planning', description: 'Planning' },
      { id: 'plan-review', column: 'Plan Review', description: 'Plan Review' },
      { id: 'in-progress', column: 'In Progress', description: 'In Progress' },
      { id: 'blocked', column: 'Blocked', description: 'Blocked' },
      { id: 'in-review', column: 'In Review', description: 'In Review' },
      { id: 'done', column: 'Done', description: 'Done' },
      { id: 'discarded', column: 'Discarded', description: 'Discarded' },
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

describe('AC1: loomwork.yaml schema v3 validation (and v1/v2 migration check)', () => {
  it('validates a v3 loomwork.yaml with roster, language, orca, and reserved sections', () => {
    const raw = stringifyYaml(validLoomworkV3Object());
    const parsed = parseBacklogConfig(raw);
    const reparsed = parseBacklogConfig(serializeBacklogConfig(parsed));

    expect(reparsed).toEqual(parsed);
    const asRecord = parsed as unknown as Record<string, unknown>;
    expect(asRecord.schemaVersion).toBe(3);
    expect(asRecord.orca).toEqual({});
    expect(asRecord.wip).toEqual({ maxInProgress: 4 });
    expect(asRecord.dor).toEqual({ requiredSections: ['objective', 'context'] });
    expect(asRecord.tdd).toEqual({ requireRedCommit: true });

    const serializedObj = parseYaml(serializeBacklogConfig(parsed)) as Record<string, unknown>;
    expect(serializedObj.schemaVersion).toBe(3);
    expect((serializedObj.project as Record<string, unknown>).language).toBe('en');
    expect((serializedObj.roster as Record<string, unknown>).builder).toEqual({
      tool: 'antigravity',
      model: 'gemini-4-hydrogen-high',
    });
  });

  it('rejects v1 and v2 loomwork.yaml with MIGRATION_REQUIRED while BacklogConfigV1Schema/V2Schema parse them', () => {
    const v2 = {
      ...validLoomworkV3Object(),
      schemaVersion: 2,
    };
    expect(BacklogConfigV2Schema.safeParse(v2).success).toBe(true);
    expect(() => parseBacklogConfig(stringifyYaml(v2))).toThrowError(/migrate/i);

    const v1 = {
      ...validLoomworkV3Object(),
      schemaVersion: 1,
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
    };
    expect(BacklogConfigV1Schema.safeParse(v1).success).toBe(true);
    expect(() => parseBacklogConfig(stringifyYaml(v1))).toThrowError(/migrate/i);
  });

  it('defaults project.language to "en" when omitted and rejects non-BCP-47 values', () => {
    const omitted = validLoomworkV3Object();
    delete (omitted.project as Record<string, unknown>).language;
    const parsed = parseBacklogConfig(stringifyYaml(omitted)) as unknown as {
      project: { language: string };
    };
    expect(parsed.project.language).toBe('en');

    const bad = validLoomworkV3Object();
    (bad.project as Record<string, unknown>).language = 'english language';
    expect(() => parseBacklogConfig(stringifyYaml(bad))).toThrowError(/language/i);
  });

  it('rejects an unknown top-level key naming the field', () => {
    const invalid = { ...validLoomworkV3Object(), unexpectedSection: { foo: 1 } };
    expect(() => parseBacklogConfig(stringifyYaml(invalid))).toThrowError(BacklogError);
    expect(() => parseBacklogConfig(stringifyYaml(invalid))).toThrowError(/unexpectedSection/);
  });

  it('rejects a roster entry without tool naming the field', () => {
    const invalid = validLoomworkV3Object();
    const roster = invalid.roster as Record<string, Record<string, unknown>>;
    roster.builder = { model: 'gemini-4-hydrogen-high' };

    expect(() => parseBacklogConfig(stringifyYaml(invalid))).toThrowError(BacklogError);
    expect(() => parseBacklogConfig(stringifyYaml(invalid))).toThrowError(/tool/);
  });

  it('rejects reserved sections or orca when they are not plain objects', () => {
    for (const field of ['orca', 'wip', 'dor', 'tdd'] as const) {
      for (const badValue of ['not-an-object', 42, ['a']]) {
        const invalid = { ...validLoomworkV3Object(), [field]: badValue };
        expect(
          () => parseBacklogConfig(stringifyYaml(invalid)),
          `${field}=${String(badValue)}`,
        ).toThrowError(BacklogError);
      }
    }
  });
});
