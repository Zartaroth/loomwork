import { describe, expect, it } from 'vitest';
import { buildBacklogConfig } from '../../../core/init/index.ts';
import { READY_SPEC } from '../../../test-support/ready-spec.ts';
import {
  parseBacklogConfig,
  parseTicket,
  serializeBacklogConfig,
  serializeTicket,
} from '../../index.ts';
import { evaluateDefinitionOfReady } from '../../workflow/index.ts';
import {
  DEFAULT_TDD_CONFIG,
  evaluateTicketCriticality,
  getTddRedSha,
  isTicketCritical,
  resolveTddConfig,
  resolveTddRedAuthor,
} from '../tdd.ts';
import type { Ticket, TicketFrontmatter } from '../../ticket/index.ts';

function makeFrontmatter(overrides: Partial<TicketFrontmatter> = {}): TicketFrontmatter {
  return {
    id: 'LW-0100',
    title: 'Sample ticket',
    type: 'feature',
    phase: 1,
    area: ['core'],
    role: 'builder',
    size: 'L',
    priority: 'alta',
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
    ...overrides,
  };
}

describe('critical areas, critical field, and tdd.red schema', () => {
  it('evaluates criticalAreas and ticket critical override', () => {
    const baseConfig = buildBacklogConfig({
      name: 'demo',
      prefix: 'LW',
      areas: ['core', 'security', 'docs'],
    });
    expect(resolveTddConfig(baseConfig).criticalAreas).toEqual([]);
    expect(DEFAULT_TDD_CONFIG.criticalAreas).toEqual([]);

    const config = {
      ...baseConfig,
      tdd: { criticalAreas: ['security'] },
    };
    const reparsed = parseBacklogConfig(serializeBacklogConfig(config));
    expect(resolveTddConfig(reparsed).criticalAreas).toEqual(['security']);

    const inCriticalArea = makeFrontmatter({ area: ['security'] });
    expect(isTicketCritical(inCriticalArea, reparsed)).toBe(true);
    expect(evaluateTicketCriticality(inCriticalArea, reparsed)).toEqual({
      critical: true,
      source: 'critical-area',
      matchedAreas: ['security'],
    });

    const nonCriticalArea = makeFrontmatter({ area: ['docs'] });
    expect(isTicketCritical(nonCriticalArea, reparsed)).toBe(false);

    const forcedTrue = makeFrontmatter({ area: ['docs'], critical: true });
    expect(isTicketCritical(forcedTrue, reparsed)).toBe(true);
    expect(evaluateTicketCriticality(forcedTrue, reparsed).source).toBe('ticket-override');

    const forcedFalse = makeFrontmatter({ area: ['security'], critical: false });
    expect(isTicketCritical(forcedFalse, reparsed)).toBe(false);
    expect(evaluateTicketCriticality(forcedFalse, reparsed)).toEqual({
      critical: false,
      source: 'ticket-override',
      matchedAreas: ['security'],
    });
  });

  it('rejects unknown areas in tdd.criticalAreas when parsing config', () => {
    const config = buildBacklogConfig({ name: 'demo', prefix: 'LW', areas: ['core', 'docs'] });
    const yaml = serializeBacklogConfig({
      ...config,
      tdd: { criticalAreas: ['nonexistent-area'] },
    });
    expect(() => parseBacklogConfig(yaml)).toThrow(/criticalAreas|nonexistent-area/i);
  });

  it('marks critical tickets in evaluateDefinitionOfReady', () => {
    const config = {
      ...buildBacklogConfig({ name: 'demo', prefix: 'LW', areas: ['core', 'security'] }),
      tdd: { criticalAreas: ['security'] },
    };
    const byId = new Map<TicketFrontmatter['id'], TicketFrontmatter>();

    const critByArea = makeFrontmatter({ area: ['security'] });
    const dorArea = evaluateDefinitionOfReady(critByArea, READY_SPEC, config, byId);
    expect(dorArea.critical).toBe(true);
    expect(dorArea.criticalReason).toMatch(/security/);

    const overriddenFalse = makeFrontmatter({ area: ['security'], critical: false });
    const dorFalse = evaluateDefinitionOfReady(overriddenFalse, READY_SPEC, config, byId);
    expect(dorFalse.critical).toBe(false);

    const forcedTrue = makeFrontmatter({ area: ['core'], critical: true });
    const dorTrue = evaluateDefinitionOfReady(forcedTrue, READY_SPEC, config, byId);
    expect(dorTrue.critical).toBe(true);
  });

  it('parses legacy string red and structured red record', () => {
    const legacyTicket: Ticket = {
      frontmatter: makeFrontmatter({
        tdd: {
          red: 'abcdef1234567',
          tests: ['src/a.test.ts'],
        },
        history: [
          { at: '2026-12-07T00:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
          { at: '2026-12-07T01:00:00.000Z', by: 'worker:solver', action: 'red' },
        ],
      }),
      sections: { spec: READY_SPEC, plan: '', log: '', report: '' },
      body: '',
    };
    const parsedLegacy = parseTicket(serializeTicket(legacyTicket));
    expect(parsedLegacy.frontmatter.tdd?.red).toBe('abcdef1234567');
    expect(getTddRedSha(parsedLegacy.frontmatter.tdd!.red)).toBe('abcdef1234567');
    expect(resolveTddRedAuthor(parsedLegacy.frontmatter)).toEqual({
      sha: 'abcdef1234567',
      by: 'worker:solver',
      dispatch: null,
    });

    const structuredTicket: Ticket = {
      frontmatter: makeFrontmatter({
        critical: true,
        tdd: {
          red: {
            sha: '1234567abcdef',
            by: 'worker:solver',
            dispatch: 'ctx_solver_1',
          },
          tests: ['src/a.test.ts'],
        },
      }),
      sections: { spec: READY_SPEC, plan: '', log: '', report: '' },
      body: '',
    };
    const parsedStructured = parseTicket(serializeTicket(structuredTicket));
    expect(parsedStructured.frontmatter.critical).toBe(true);
    expect(parsedStructured.frontmatter.tdd?.red).toEqual({
      sha: '1234567abcdef',
      by: 'worker:solver',
      dispatch: 'ctx_solver_1',
    });
    expect(getTddRedSha(parsedStructured.frontmatter.tdd!.red)).toBe('1234567abcdef');
    expect(resolveTddRedAuthor(parsedStructured.frontmatter)).toEqual({
      sha: '1234567abcdef',
      by: 'worker:solver',
      dispatch: 'ctx_solver_1',
    });
  });
});
