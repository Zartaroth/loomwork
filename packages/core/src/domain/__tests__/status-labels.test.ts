import { describe, expect, it } from 'vitest';
import { formatBoard } from '../../cli/formatters.ts';
import { buildBoardSummary } from '../../core/board.ts';
import { buildBacklogConfig } from '../../core/init-config.ts';
import { buildExpectedProjectFieldSpecs, formatStatusColumn } from '../../github/mapping.ts';
import { buildDefaultStatuses, getStatusColumnLabel } from '../../index.ts';

describe('AC3: status column labels follow project language (en/es, fallback en)', () => {
  const expectedEs = [
    'Propuestas',
    'Backlog',
    'Listo',
    'Planificando',
    'Revisión del plan',
    'En curso',
    'Bloqueado',
    'En revisión',
    'Hecho',
    'Descartado',
  ];

  const expectedEn = [
    'Proposals',
    'Backlog',
    'Ready',
    'Planning',
    'Plan review',
    'In progress',
    'Blocked',
    'In review',
    'Done',
    'Discarded',
  ];

  it('renders Spanish labels when language is es', () => {
    const statuses = buildDefaultStatuses('es');
    expect(statuses.map((s) => s.column)).toEqual(expectedEs);
    expect(getStatusColumnLabel('planning', 'es')).toBe('Planificando');
    expect(getStatusColumnLabel('plan-review', 'es')).toBe('Revisión del plan');

    const config = buildBacklogConfig({ name: 'demo', prefix: 'DM', language: 'es' });
    expect(config.schemaVersion).toBe(2);
    expect(config.statuses.map((s) => s.column)).toEqual(expectedEs);
    expect(formatStatusColumn('plan-review', config)).toBe('Revisión del plan');

    const board = buildBoardSummary([], undefined, config);
    expect(board.columns.map((c) => c.label)).toEqual(expectedEs);
    const renderedBoard = formatBoard(board);
    for (const label of expectedEs) {
      expect(renderedBoard).toContain(label);
    }

    const stateSpec = buildExpectedProjectFieldSpecs(config).find((f) => f.key === 'estado');
    expect(stateSpec?.options?.map((o) => o.name)).toEqual(expectedEs);
  });

  it('renders English labels when language is en or an unsupported language', () => {
    for (const language of ['en', 'fr', 'de-DE'] as const) {
      const statuses = buildDefaultStatuses(language);
      expect(statuses.map((s) => s.column)).toEqual(expectedEn);
      expect(getStatusColumnLabel('planning', language)).toBe('Planning');
      expect(getStatusColumnLabel('plan-review', language)).toBe('Plan review');

      const config = buildBacklogConfig({ name: 'demo', prefix: 'DM', language });
      expect(config.schemaVersion).toBe(2);
      expect(config.statuses.map((s) => s.column)).toEqual(expectedEn);
      expect(formatStatusColumn('plan-review', config)).toBe('Plan review');

      const board = buildBoardSummary([], undefined, config);
      expect(board.columns.map((c) => c.label)).toEqual(expectedEn);
      const renderedBoard = formatBoard(board);
      for (const label of expectedEn) {
        expect(renderedBoard).toContain(label);
      }

      const stateSpec = buildExpectedProjectFieldSpecs(config).find((f) => f.key === 'estado');
      expect(stateSpec?.options?.map((o) => o.name)).toEqual(expectedEn);
    }
  });
});
