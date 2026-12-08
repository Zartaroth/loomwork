import { describe, expect, it } from 'vitest';
import {
  PROPOSE_TYPES,
  TICKET_PRIORITIES,
  TICKET_SIZES,
  TICKET_TYPES,
  type PhaseConfig,
  type TicketFrontmatter,
  type TicketStatus,
} from '../../../vendor/backlog-core.mjs';
import {
  DEFAULT_PANEL_ROLES,
  PANEL_PROPOSE_TYPES,
  PANEL_TICKET_PRIORITIES,
  PANEL_TICKET_SIZES,
  PANEL_TICKET_TYPES,
} from '../constants.ts';
import type { TicketCardDto } from '../../protocol.ts';
import {
  COMPACT_VIEW_BREAKPOINT_PX,
  computePendingDeps,
  computePhaseSummaries,
  countActiveDropdownFilters,
  DEFAULT_FILTERS,
  extractChecklistStats,
  filterTickets,
  groupTicketsByStatus,
  isListGroupCollapsed,
  KANBAN_STATUS_ORDER,
  resolveViewMode,
  toggleMarkdownChecklistItem,
} from '../board-logic.ts';

function makeCard(overrides: Partial<TicketFrontmatter> = {}, body = ''): TicketCardDto {
  const fm: TicketFrontmatter = {
    id: 'FIV-0001',
    title: 'Ticket de prueba',
    type: 'feature',
    phase: 0,
    area: ['tools'],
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
    created: { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator' },
    history: [],
    ...overrides,
  };
  return {
    frontmatter: fm,
    body,
    sections: { spec: body, plan: '', log: '', report: '' },
    allowedTransitions: [],
    depsInfo: [],
    pendingDepsCount: 0,
    liveAgent: null,
    prStatus: null,
    links: { prUrl: null, worktreeWorkspaceId: null, workerTerminalId: null },
    permissions: { edit: true, comment: true, approve: true, reject: true },
  };
}

const PHASES: PhaseConfig[] = [
  { id: 0, name: 'Base', description: 'Base' },
  { id: 1, name: 'Comercial', description: 'Comercial' },
];

describe('filterTickets', () => {
  const tickets = [
    makeCard({
      id: 'FIV-0001',
      title: 'API de clientes',
      phase: 1,
      role: 'builder',
      area: ['api'],
      type: 'feature',
      priority: 'alta',
      branch: 'feature/api-customers',
    }),
    makeCard({
      id: 'FIV-0002',
      title: 'Fix estilos del panel',
      phase: 0,
      role: 'solver',
      area: ['panel', 'packages'],
      type: 'fix',
      priority: 'baja',
    }),
    makeCard(
      {
        id: 'FIV-0003',
        title: 'Documentar flujo de backlog',
        phase: 0,
        role: 'runner',
        area: ['docs'],
        type: 'docs',
        priority: 'media',
      },
      'Incluye instrucciones de orquestación',
    ),
  ];

  it('returns all tickets with the default filters', () => {
    expect(filterTickets(tickets, DEFAULT_FILTERS)).toHaveLength(3);
  });

  it('filters by phase, role, area, type and priority', () => {
    expect(
      filterTickets(tickets, {
        ...DEFAULT_FILTERS,
        phase: 0,
        role: 'solver',
        area: 'packages',
        type: 'fix',
        priority: 'baja',
      }).map((t) => t.frontmatter.id),
    ).toEqual(['FIV-0002']);
  });

  it('allows skipping the phase filter with includePhase: false', () => {
    expect(
      filterTickets(
        tickets,
        { ...DEFAULT_FILTERS, phase: 1, role: 'solver' },
        { includePhase: false },
      ).map((t) => t.frontmatter.id),
    ).toEqual(['FIV-0002']);
  });

  it('filters by text in id, title, branch and body', () => {
    expect(
      filterTickets(tickets, { ...DEFAULT_FILTERS, search: 'customers' }).map(
        (t) => t.frontmatter.id,
      ),
    ).toEqual(['FIV-0001']);
    expect(
      filterTickets(tickets, { ...DEFAULT_FILTERS, search: 'orquestación' }).map(
        (t) => t.frontmatter.id,
      ),
    ).toEqual(['FIV-0003']);
  });
});

describe('groupTicketsByStatus', () => {
  it('groups into the 10 columns and sorts by priority, then by ID', () => {
    const tickets = [
      makeCard({ id: 'FIV-0004', status: 'backlog', priority: 'baja' }),
      makeCard({ id: 'FIV-0002', status: 'backlog', priority: 'alta' }),
      makeCard({ id: 'FIV-0001', status: 'backlog', priority: 'alta' }),
      makeCard({ id: 'FIV-0003', status: 'in-progress', priority: 'media' }),
      makeCard({ id: 'FIV-0005', status: 'discarded', priority: 'media' }),
    ];

    const grouped = groupTicketsByStatus(tickets);
    expect(Object.keys(grouped)).toEqual([...KANBAN_STATUS_ORDER]);
    expect(grouped.backlog.map((t) => t.frontmatter.id)).toEqual([
      'FIV-0001',
      'FIV-0002',
      'FIV-0004',
    ]);
    expect(grouped['in-progress'].map((t) => t.frontmatter.id)).toEqual(['FIV-0003']);
    expect(grouped.discarded.map((t) => t.frontmatter.id)).toEqual(['FIV-0005']);

    const emptyStatuses: TicketStatus[] = [
      'proposed',
      'ready',
      'planning',
      'plan-review',
      'blocked',
      'in-review',
      'done',
    ];
    for (const status of emptyStatuses) {
      expect(grouped[status]).toEqual([]);
    }
  });
});

describe('computePhaseSummaries', () => {
  it('computes counts and progress percentage excluding proposals and discarded tickets', () => {
    const tickets = [
      makeCard({ id: 'FIV-0001', phase: 0, status: 'done' }),
      makeCard({ id: 'FIV-0002', phase: 0, status: 'in-progress' }),
      makeCard({ id: 'FIV-0003', phase: 0, status: 'proposed' }),
      makeCard({ id: 'FIV-0004', phase: 0, status: 'discarded' }),
      makeCard({ id: 'FIV-0005', phase: 1, status: 'done' }),
      makeCard({ id: 'FIV-0006', phase: null, status: 'backlog' }),
    ];

    const summaries = computePhaseSummaries(tickets, PHASES);
    expect(summaries.map((s) => s.key)).toEqual(['all', 'phase-0', 'phase-1', 'phase-null']);

    const fase0 = summaries[1];
    expect(fase0?.doneCount).toBe(1);
    expect(fase0?.total).toBe(4);
    expect(fase0?.percent).toBe(50);

    const fase1 = summaries[2];
    expect(fase1?.percent).toBe(100);
  });
});

describe('computePendingDeps and checklist helpers', () => {
  it('detects done, pending and missing dependencies', () => {
    const a = makeCard({ id: 'FIV-0001', status: 'done' }).frontmatter;
    const b = makeCard({ id: 'FIV-0002', status: 'in-progress' }).frontmatter;
    const c = makeCard({ id: 'FIV-0003', deps: ['FIV-0001', 'FIV-0002', 'FIV-0099'] }).frontmatter;
    const map = new Map([
      [a.id, a],
      [b.id, b],
      [c.id, c],
    ]);

    const res = computePendingDeps(c, map);
    expect(res.pendingCount).toBe(2);
    expect(res.depsInfo).toEqual([
      { id: 'FIV-0001', status: 'done', done: true },
      { id: 'FIV-0002', status: 'in-progress', done: false },
      { id: 'FIV-0099', status: 'missing', done: false },
    ]);
  });

  it('extracts and toggles Markdown checklist items', () => {
    const body = '## Hecho cuando\n- [ ] Lint en verde\n- [x] Tests en verde\n';
    expect(extractChecklistStats(body)).toEqual({
      total: 2,
      done: 1,
      items: [
        { index: 0, text: 'Lint en verde', checked: false },
        { index: 1, text: 'Tests en verde', checked: true },
      ],
    });
    expect(toggleMarkdownChecklistItem(body, 0)).toBe(
      '## Hecho cuando\n- [x] Lint en verde\n- [x] Tests en verde\n',
    );
  });

  it('keeps the panel constants in sync with @loomwork/core', () => {
    expect(DEFAULT_PANEL_ROLES).toEqual(['builder', 'solver', 'runner', 'orchestrator', 'owner']);
    expect(PANEL_PROPOSE_TYPES).toEqual([...PROPOSE_TYPES]);
    expect(PANEL_TICKET_PRIORITIES).toEqual([...TICKET_PRIORITIES]);
    expect(PANEL_TICKET_SIZES).toEqual([...TICKET_SIZES]);
    expect(PANEL_TICKET_TYPES).toEqual([...TICKET_TYPES]);
  });
});

describe('view mode and compact list helpers', () => {
  it('chooses the list below the threshold in the panel and always the kanban in the editor', () => {
    expect(resolveViewMode('panel', 420)).toBe('list');
    expect(resolveViewMode('panel', COMPACT_VIEW_BREAKPOINT_PX - 1)).toBe('list');
    expect(resolveViewMode('panel', COMPACT_VIEW_BREAKPOINT_PX)).toBe('kanban');
    expect(resolveViewMode('panel', 1200)).toBe('kanban');
    expect(resolveViewMode('editor', 420)).toBe('kanban');
    expect(resolveViewMode('editor', 1600)).toBe('kanban');
  });

  it('collapses discarded by default and respects saved overrides', () => {
    expect(isListGroupCollapsed('discarded', {})).toBe(true);
    expect(isListGroupCollapsed('in-progress', {})).toBe(false);
    expect(isListGroupCollapsed('discarded', { discarded: false })).toBe(false);
    expect(isListGroupCollapsed('done', { done: true })).toBe(true);
  });

  it('counts only the active dropdown filters for the collapse button', () => {
    expect(countActiveDropdownFilters(DEFAULT_FILTERS)).toBe(0);
    expect(
      countActiveDropdownFilters({
        ...DEFAULT_FILTERS,
        search: 'texto',
        phase: 1,
        role: 'builder',
        priority: 'alta',
      }),
    ).toBe(2);
  });
});
