import { describe, expect, it } from 'vitest';
import {
  buildMutationProposalSpec,
  computeMutationReportHash,
  extractMutationTargetsFromSpec,
  parseStrykerReport,
  summarizeSurvivingMutants,
} from '../mutation-report.ts';

const SAMPLE_REPORT = {
  schemaVersion: '2',
  thresholds: { high: 80, low: 60 },
  files: {
    'src/domain/alpha.ts': {
      language: 'typescript',
      source: 'export const a = 1;',
      mutants: [
        {
          id: '1',
          mutatorName: 'ConditionalExpression',
          replacement: 'false',
          location: { start: { line: 10, column: 5 }, end: { line: 10, column: 12 } },
          status: 'Survived',
        },
        {
          id: '2',
          mutatorName: 'ArithmeticOperator',
          replacement: '-',
          location: { start: { line: 14, column: 8 }, end: { line: 14, column: 9 } },
          status: 'Survived',
        },
        {
          id: '3',
          mutatorName: 'BooleanLiteral',
          replacement: 'true',
          location: { start: { line: 22, column: 3 }, end: { line: 22, column: 8 } },
          status: 'Survived',
        },
        {
          id: '4',
          mutatorName: 'EqualityOperator',
          replacement: '!==',
          location: { start: { line: 30, column: 4 }, end: { line: 30, column: 7 } },
          status: 'Killed',
        },
      ],
    },
    'src/domain/beta.ts': {
      language: 'typescript',
      source: 'export const b = 2;',
      mutants: [
        {
          id: '5',
          mutatorName: 'StringLiteral',
          replacement: '""',
          location: { start: { line: 5, column: 1 }, end: { line: 5, column: 4 } },
          status: 'Survived',
        },
        {
          id: '6',
          mutatorName: 'BlockStatement',
          replacement: '{}',
          location: { start: { line: 9, column: 1 }, end: { line: 9, column: 4 } },
          status: 'Survived',
        },
      ],
    },
  },
};

describe('mutation report parsing and proposal formatting', () => {
  it('groups surviving mutants, filters by min-survivors, and formats spec with report hash', () => {
    const raw = JSON.stringify(SAMPLE_REPORT);
    const parsed = parseStrykerReport(raw);
    const hash = computeMutationReportHash(raw);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);

    const groups = summarizeSurvivingMutants(parsed, 3);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.file).toBe('src/domain/alpha.ts');
    expect(groups[0]?.mutants).toHaveLength(3);
    expect(groups[0]?.mutants[0]).toEqual({
      id: '1',
      line: 10,
      mutatorName: 'ConditionalExpression',
      replacement: 'false',
    });

    const spec = buildMutationProposalSpec(groups[0]!, hash);
    expect(spec).toContain('src/domain/alpha.ts');
    expect(spec).toContain(hash);
    expect(spec).toContain('10');
    expect(spec).toContain('ConditionalExpression');
    expect(spec).toContain('false');
    expect(extractMutationTargetsFromSpec(spec)).toContainEqual({
      file: 'src/domain/alpha.ts',
      reportHash: hash,
    });
  });
});
