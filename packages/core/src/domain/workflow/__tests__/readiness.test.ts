import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DOR_CONFIG,
  evaluateDefinitionOfReady,
  normalizeSpecHeading,
  parseSpecSubsections,
  resolveDorConfig,
} from '../readiness.ts';
import { DEFAULT_WIP_CONFIG, resolveWipConfig } from '../wip.ts';
import { BacklogConfigSchema } from '../schema.ts';
import { buildBacklogConfig } from '../../core/init-config.ts';
import type { TicketFrontmatter, TicketId } from '../types.ts';

const READY_SPEC = [
  '### Objective',
  'Do the thing.',
  '',
  '### Context',
  'Read the SDD.',
  '',
  '### Scope',
  'Only core.',
  '',
  '### Done when',
  '- [ ] AC1 — It works.',
  '- [ ] AC2 — It is tested.',
].join('\n');

function makeTicket(overrides: Partial<TicketFrontmatter> = {}): TicketFrontmatter {
  return {
    id: 'LW-0002' as TicketId,
    title: 'Ticket',
    type: 'feature',
    phase: null,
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
    ...overrides,
  };
}

describe('LW-0007 readiness domain', () => {
  it('normalises spec headings case-insensitively and without punctuation', () => {
    expect(normalizeSpecHeading('Done when')).toBe('done-when');
    expect(normalizeSpecHeading('  DONE   when: ')).toBe('done-when');
    expect(normalizeSpecHeading('Context to read')).toBe('context-to-read');
    expect(normalizeSpecHeading('Objective.')).toBe('objective');
  });

  it('parses H3 subsections of the Spec', () => {
    const sections = parseSpecSubsections(READY_SPEC);
    expect([...sections.keys()]).toEqual(['objective', 'context', 'scope', 'done-when']);
    expect(sections.get('objective')).toBe('Do the thing.');
  });

  it('resolves dor and wip defaults when the sections are missing', () => {
    const config = buildBacklogConfig({ name: 't', prefix: 'LW', areas: ['core'] });
    expect(resolveDorConfig(config)).toEqual(DEFAULT_DOR_CONFIG);
    expect(resolveWipConfig(config)).toEqual(DEFAULT_WIP_CONFIG);
    expect(DEFAULT_DOR_CONFIG).toEqual({
      requiredSections: ['objective', 'context', 'scope', 'done-when'],
      requireAcceptanceIds: true,
      bugNeedsRegressionTest: true,
    });
    expect(DEFAULT_WIP_CONFIG).toEqual({ maxActive: 4, maxActivePerActor: 2 });

    const partial = BacklogConfigSchema.parse({ ...config, dor: { requireAcceptanceIds: false } });
    expect(resolveDorConfig(partial).requireAcceptanceIds).toBe(false);
    expect(resolveDorConfig(partial).bugNeedsRegressionTest).toBe(true);
  });

  it('rejects unknown keys and bad values in dor and wip', () => {
    const config = buildBacklogConfig({ name: 't', prefix: 'LW', areas: ['core'] });
    expect(BacklogConfigSchema.safeParse({ ...config, dor: { nope: true } }).success).toBe(false);
    expect(BacklogConfigSchema.safeParse({ ...config, wip: { maxActive: 0 } }).success).toBe(false);
  });

  it('passes a complete ticket and lists every failing rule otherwise', () => {
    const config = buildBacklogConfig({ name: 't', prefix: 'LW', areas: ['core'] });
    const dep = makeTicket({ id: 'LW-0001' as TicketId, status: 'in-progress' });
    const byId = new Map([[dep.id, dep]]);

    const ok = evaluateDefinitionOfReady(makeTicket(), READY_SPEC, config, byId);
    expect(ok.ready).toBe(true);
    expect(ok.rules.every((r) => r.ok)).toBe(true);

    const bad = evaluateDefinitionOfReady(
      makeTicket({ size: 'XL', deps: [dep.id], role: 'ghost' }),
      '### Objective\nX\n\n### Done when\n- [ ] works\n',
      config,
      byId,
    );
    expect(bad.ready).toBe(false);
    expect(bad.rules.filter((r) => !r.ok).map((r) => r.id)).toEqual([
      'sections',
      'acceptance-ids',
      'size',
      'deps',
      'role',
    ]);
    expect(bad.rules.find((r) => r.id === 'size')?.message).toMatch(/split/i);
  });

  it('requires at least one checkbox in Done when', () => {
    const config = buildBacklogConfig({ name: 't', prefix: 'LW', areas: ['core'] });
    const spec = READY_SPEC.replace(
      /- \[ \] AC1 — It works\.\n- \[ \] AC2 — It is tested\./,
      'Nothing.',
    );
    const report = evaluateDefinitionOfReady(makeTicket(), spec, config, new Map());
    expect(report.rules.filter((r) => !r.ok).map((r) => r.id)).toEqual(['done-when']);
  });

  it('matches a required section by its leading words ("Context to read" satisfies context)', () => {
    const config = buildBacklogConfig({ name: 't', prefix: 'LW', areas: ['core'] });
    const spec = READY_SPEC.replace('### Context', '### Context to read');
    expect(evaluateDefinitionOfReady(makeTicket(), spec, config, new Map()).ready).toBe(true);
  });

  it('accepts process items next to AC items and refuses repeated AC ids', () => {
    const config = buildBacklogConfig({ name: 't', prefix: 'LW', areas: ['core'] });
    const withProcess = READY_SPEC.replace(
      '- [ ] AC2 — It is tested.',
      [
        '- [ ] AC2 — It is tested.',
        '- [ ] Red commit first; `pnpm lint`, `pnpm typecheck` and `pnpm test` green.',
        '- [ ] PR against `develop` with a changeset.',
      ].join('\n'),
    );
    expect(evaluateDefinitionOfReady(makeTicket(), withProcess, config, new Map()).ready).toBe(
      true,
    );

    const duplicated = READY_SPEC.replace('- [ ] AC2 — It is tested.', '- [ ] AC1 — It is tested.');
    const report = evaluateDefinitionOfReady(makeTicket(), duplicated, config, new Map());
    const rule = report.rules.find((r) => r.id === 'acceptance-ids');
    expect(rule?.ok).toBe(false);
    expect(rule?.message).toContain('AC1');

    const onlyProcess = READY_SPEC.replace(
      /- \[ \] AC1 — It works\.\n- \[ \] AC2 — It is tested\./,
      '- [ ] Red commit first.',
    );
    expect(
      evaluateDefinitionOfReady(makeTicket(), onlyProcess, config, new Map()).rules.find(
        (r) => r.id === 'acceptance-ids',
      )?.ok,
    ).toBe(false);
  });
});
