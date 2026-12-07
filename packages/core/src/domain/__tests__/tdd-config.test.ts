import { describe, expect, it } from 'vitest';
import { buildBacklogConfig } from '../../core/init-config.ts';
import {
  parseBacklogConfig,
  parseTicket,
  serializeBacklogConfig,
  serializeTicket,
  serializeTicketSections,
} from '../codec.ts';
import { upsertReportSubsection } from '../test-contract.ts';
import {
  DEFAULT_TDD_CONFIG,
  matchesTestFilePatterns,
  resolveAreaChecks,
  resolveTddConfig,
  resolveTicketTddPolicy,
  substituteCommandPlaceholders,
} from '../tdd.ts';
import type { Ticket } from '../types.ts';

describe('tdd config and helpers', () => {
  it('resolves SDD §9.3 defaults when tdd section is missing', () => {
    const config = buildBacklogConfig({ name: 'demo', prefix: 'DM' });
    expect(config.tdd).toBeUndefined();
    const resolved = resolveTddConfig(config);
    expect(resolved).toEqual(DEFAULT_TDD_CONFIG);
    expect(resolveTicketTddPolicy('feature', 'S', config)).toBe('optional');
    expect(resolveTicketTddPolicy('feature', 'M', config)).toBe('required');
    expect(resolveTicketTddPolicy('feature', 'L', config)).toBe('required');
    expect(resolveTicketTddPolicy('fix', 'S', config)).toBe('optional');
    expect(resolveTicketTddPolicy('fix', 'M', config)).toBe('required');
    expect(resolveTicketTddPolicy('bug', 'S', config)).toBe('required');
    expect(resolveTicketTddPolicy('chore', 'L', config)).toBe('none');
    expect(resolveTicketTddPolicy('docs', 'M', config)).toBe('none');
    expect(resolveTicketTddPolicy('spike', 'S', config)).toBe('none');
  });

  it('merges partial tdd overrides over defaults', () => {
    const config = buildBacklogConfig({ name: 'demo', prefix: 'DM' });
    config.tdd = {
      testFilePatterns: ['tests/**/*.test.ts'],
      policy: {
        feature: { S: 'required' },
        chore: { L: 'optional' },
      },
    };
    const resolved = resolveTddConfig(config);
    expect(resolved.testFilePatterns).toEqual(['tests/**/*.test.ts']);
    expect(resolved.policy.feature.S).toBe('required');
    expect(resolved.policy.feature.M).toBe('required');
    expect(resolved.policy.chore.L).toBe('optional');
    expect(resolved.policy.chore.S).toBe('none');
  });

  it('matches testFilePatterns against repository-relative paths', () => {
    const patterns = DEFAULT_TDD_CONFIG.testFilePatterns;
    expect(matchesTestFilePatterns('foo.test.ts', patterns)).toBe(true);
    expect(matchesTestFilePatterns('packages/core/src/domain/tdd.spec.ts', patterns)).toBe(true);
    expect(matchesTestFilePatterns('packages/core/src/__tests__/helper.ts', patterns)).toBe(true);
    expect(matchesTestFilePatterns('__tests__/nested/setup.ts', patterns)).toBe(true);
    expect(matchesTestFilePatterns('packages/core/src/domain/tdd.ts', patterns)).toBe(false);
    expect(matchesTestFilePatterns('src/my__tests__/helper.ts', patterns)).toBe(false);
  });

  it('keeps tdd optional on tickets and roundtrips when present', () => {
    const ticketWithoutTdd: Ticket = {
      frontmatter: {
        id: 'DM-0001',
        title: 'Legacy style ticket',
        type: 'feature',
        phase: 0,
        area: ['core'],
        role: 'builder',
        size: 'M',
        priority: 'media',
        status: 'backlog',
        deps: [],
        parent: null,
        assignee: null,
        branch: null,
        pr: null,
        github: null,
        created: { at: '2026-12-07T00:00:00.000Z', by: 'orchestrator' },
        history: [
          { at: '2026-12-07T00:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
        ],
      },
      sections: { spec: 'Objective', plan: '', log: '', report: '' },
      body: serializeTicketSections({ spec: 'Objective', plan: '', log: '', report: '' }),
    };

    const parsedWithout = parseTicket(serializeTicket(ticketWithoutTdd));
    expect(parsedWithout.frontmatter.tdd).toBeUndefined();

    const withTdd: Ticket = {
      ...ticketWithoutTdd,
      frontmatter: {
        ...ticketWithoutTdd.frontmatter,
        tdd: {
          red: 'abcdef1234567',
          tests: ['packages/core/src/a.test.ts'],
          verified: { at: '2026-12-07T01:00:00.000Z', ok: true, commit: '1234567abcdef' },
          unlocks: [
            {
              file: 'packages/core/src/a.test.ts',
              reason: 'Clarified AC1',
              at: '2026-12-07T00:30:00.000Z',
              by: 'orchestrator',
            },
          ],
        },
      },
    };

    const rawWith = serializeTicket(withTdd);
    const parsedWith = parseTicket(rawWith);
    expect(parsedWith.frontmatter.tdd).toEqual(withTdd.frontmatter.tdd);
  });

  it('replaces existing Test contract subsection in Report while preserving surrounding notes', () => {
    const initial = [
      'Checks: lint ok.',
      '',
      '### Test contract',
      '',
      '| File | Status | Findings |',
      '| --- | --- | --- |',
      '| `old.test.ts` | flagged | [fewer-expects] |',
      '',
      '### Checks',
      '',
      'All green.',
    ].join('\n');

    const replacement = [
      '### Test contract',
      '',
      '| File | Status | Findings |',
      '| --- | --- | --- |',
      '| `new.test.ts` | ok | — |',
    ].join('\n');

    const updated = upsertReportSubsection(initial, '### Test contract', replacement);
    expect(updated).toContain('Checks: lint ok.');
    expect(updated).toContain('`new.test.ts` | ok');
    expect(updated).not.toContain('`old.test.ts`');
    expect(updated).toContain('### Checks\n\nAll green.');
  });

  it('AC3: resolves and roundtrips tdd testCommand, relatedCommand, baseBranch, and checks with placeholders', () => {
    const config = buildBacklogConfig({ name: 'demo', prefix: 'DM', areas: ['core', 'web'] });
    const defaults = resolveTddConfig(config);
    expect(defaults.testCommand).toBe('pnpm turbo run test --filter=...[{base}]');
    expect(defaults.relatedCommand).toBe('pnpm vitest related --run {files}');
    expect(defaults.checks).toEqual({});
    expect(defaults.baseBranch).toBeUndefined();

    config.tdd = {
      baseBranch: 'origin/develop',
      testCommand: 'pnpm turbo run test --filter=...[{base}]',
      relatedCommand: 'pnpm vitest related --run {files}',
      checks: {
        core: ['pnpm lint', 'pnpm typecheck'],
        web: ['pnpm --filter web lint', 'pnpm typecheck'],
      },
    };
    const yaml = serializeBacklogConfig(config);
    const reparsed = parseBacklogConfig(yaml);
    expect(reparsed.tdd).toEqual(config.tdd);

    const resolved = resolveTddConfig(reparsed);
    expect(resolved.baseBranch).toBe('origin/develop');
    expect(resolved.checks.core).toEqual(['pnpm lint', 'pnpm typecheck']);

    expect(
      substituteCommandPlaceholders(resolved.testCommand, { base: 'abc1234', files: [] }),
    ).toBe('pnpm turbo run test --filter=...[abc1234]');
    expect(
      substituteCommandPlaceholders(resolved.relatedCommand, {
        base: 'abc1234',
        files: ['packages/core/src/a.ts', 'packages/core/src/my file.test.ts'],
      }),
    ).toBe("pnpm vitest related --run packages/core/src/a.ts 'packages/core/src/my file.test.ts'");

    expect(resolveAreaChecks(['core', 'web'], resolved.checks)).toEqual([
      'pnpm lint',
      'pnpm typecheck',
      'pnpm --filter web lint',
    ]);
  });
});
