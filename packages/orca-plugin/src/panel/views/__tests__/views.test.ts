import { describe, expect, it } from 'vitest';
import { buildBacklogConfig } from '../../../vendor/backlog-core.mjs';
import { groupTicketsByStatus, KANBAN_STATUS_ORDER } from '../../domain/board-logic.ts';
import type { BacklogSnapshot, TicketCardDto } from '../../protocol.ts';
import { renderBoardHtml } from '../board-view.ts';
import { renderDetailDrawerHtml } from '../detail-drawer.ts';
import { applyUiStatePatch, createInitialPanelState, getVisibleTicketOrder } from '../state.ts';
import type { PanelUiState } from '../../protocol.ts';

const DEFAULT_BACKLOG_CONFIG = buildBacklogConfig({
  name: 'fivold-platform',
  prefix: 'FIV',
  areas: ['api', 'panel', 'portal', 'packages', 'e2e', 'docs', 'tools'],
});

function sampleSnapshot(): BacklogSnapshot {
  const card1: TicketCardDto = {
    frontmatter: {
      id: 'FIV-0001',
      title: 'Implementar vistas adaptables del plugin',
      type: 'feature',
      phase: 0,
      area: ['tools'],
      role: 'builder',
      size: 'L',
      priority: 'alta',
      status: 'in-progress',
      deps: ['FIV-0002'],
      parent: null,
      assignee: { dispatch: 'ctx_1', session: 'sess_1' },
      branch: 'feature/plugin-views',
      pr: 42,
      github: null,
      created: { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator' },
      history: [
        { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
      ],
    },
    body: '## Spec\n\n## Objetivo\nVista adaptable.\n\n## Plan\n\n- [x] T1 One\n- [x] T2 Two\n- [x] T3 Three\n- [ ] T4 Four\n- [ ] T5 Five\n\n## Log\n\n- 2026-12-03T11:00:00.000Z · worker:builder · Progress note\n\n## Report\n\nChecks green.\n',
    sections: {
      spec: '## Objetivo\nVista adaptable.\n- [ ] AC1',
      plan: '- [x] T1 One\n- [x] T2 Two\n- [x] T3 Three\n- [ ] T4 Four\n- [ ] T5 Five',
      log: '- 2026-12-03T11:00:00.000Z · worker:builder · Progress note',
      report: 'Checks green.',
    },
    allowedTransitions: [],
    depsInfo: [{ id: 'FIV-0002', status: 'backlog', done: false }],
    pendingDepsCount: 1,
    liveAgent: {
      state: 'working',
      label: 'Working',
      tone: 'accent',
      pulse: true,
      terminalId: 'term_1',
      sessionId: 'sess_1',
      workspaceId: 'ws_1',
      title: 'Agy',
      updatedAt: 1000,
    },
    prStatus: { pr: 42, state: 'open', label: 'Abierto', url: null, checkedAt: 1000 },
    links: { prUrl: null, worktreeWorkspaceId: null, workerTerminalId: 'term_1' },
    permissions: { edit: true, comment: true, approve: true, reject: true },
  };

  const card2: TicketCardDto = {
    ...card1,
    frontmatter: {
      ...card1.frontmatter,
      id: 'FIV-0002',
      title: 'Ticket descartado de ejemplo',
      status: 'discarded',
      deps: [],
      pr: null,
    },
    depsInfo: [],
    pendingDepsCount: 0,
    liveAgent: null,
    prStatus: null,
  };

  return {
    status: 'ready',
    backlogDir: '/tmp/repo/.loomwork',
    mainWorktreeDir: '/tmp/repo',
    source: 'workspace',
    actor: {
      role: 'owner',
      tier: null,
      actor: 'owner',
      ownedTicketId: null,
      rule: 'override',
      worktree: null,
      sessionId: null,
      dispatchId: null,
      terminalHandle: null,
      orcaAgent: null,
      reason: 'test',
    },
    config: DEFAULT_BACKLOG_CONFIG,
    tickets: [card1, card2],
    checkIssuesCount: 0,
    updatedAt: '2026-12-03T12:00:00.000Z',
  };
}

describe('adaptive views rendering', () => {
  it('offers as area filter the areas declared in the backlog configuration', () => {
    const state = createInitialPanelState({ surface: 'panel', viewportWidth: 960 });
    state.loading = false;
    const snapshot = sampleSnapshot();
    snapshot.config = buildBacklogConfig({
      name: 'loomwork',
      prefix: 'LW',
      areas: ['core', 'board-ui'],
    });
    state.snapshot = snapshot;
    const html = renderBoardHtml(state);
    expect(html).toContain('<option value="board-ui"');
    expect(html).not.toContain('<option value="portal"');
  });

  it('renders a compact grouped list and collapsed filters when the panel is narrow', () => {
    const state = createInitialPanelState({ surface: 'panel', viewportWidth: 420 });
    state.loading = false;
    state.snapshot = sampleSnapshot();

    const html = renderBoardHtml(state);
    expect(html).toContain('id="btn-open-board"');
    expect(html).toContain('id="btn-toggle-filters"');
    expect(html).not.toContain('class="compact-filters-drawer"');
    expect(html).toContain('class="compact-list"');
    expect(html).toContain('class="list-row prio-alta"');
    expect(html).toContain('FIV-0001');
    expect(html).toContain('Working');
    expect(html).toContain('#42 · Abierto');
    expect(html).toContain('1 dep.');
    // Discarded is collapsed by default, so FIV-0002 is not rendered until expanded
    expect(html).not.toContain('Ticket descartado de ejemplo');

    state.compactFiltersOpen = true;
    state.collapsedListGroups = { discarded: false };
    const expandedHtml = renderBoardHtml(state);
    expect(expandedHtml).toContain('class="compact-filters-drawer"');
    expect(expandedHtml).toContain('Ticket descartado de ejemplo');
  });

  it('renders the kanban with an open-large button in a wide panel and without it in the editor', () => {
    const panelWide = createInitialPanelState({ surface: 'panel', viewportWidth: 960 });
    panelWide.loading = false;
    panelWide.snapshot = sampleSnapshot();
    const wideHtml = renderBoardHtml(panelWide);
    expect(wideHtml).toContain('class="kanban-board"');
    expect(wideHtml).toContain('id="btn-open-board"');

    const editorState = createInitialPanelState({ surface: 'editor', viewportWidth: 1600 });
    editorState.loading = false;
    editorState.snapshot = sampleSnapshot();
    const editorHtml = renderBoardHtml(editorState);
    expect(editorHtml).toContain('class="kanban-board"');
    expect(editorHtml).not.toContain('id="btn-open-board"');
  });

  it('opens the detail from a selected row and respects collapsed groups in navigation', () => {
    const state = createInitialPanelState({ surface: 'panel', viewportWidth: 420 });
    state.loading = false;
    state.snapshot = sampleSnapshot();
    state.selectedTicketId = 'FIV-0001';

    const drawerHtml = renderDetailDrawerHtml(state);
    expect(drawerHtml).toContain('Ticket detail FIV-0001');
    expect(drawerHtml).toContain('id="btn-back-to-list"');
    expect(drawerHtml).toContain('Back to list');

    // In the editor, the drawer does not open unless explicitly requested
    const editorState = createInitialPanelState({ surface: 'editor', viewportWidth: 1600 });
    editorState.loading = false;
    editorState.snapshot = sampleSnapshot();
    editorState.selectedTicketId = 'FIV-0001';
    expect(renderDetailDrawerHtml(editorState)).toBe('');

    editorState.editorFallbackDrawerOpen = true;
    expect(renderDetailDrawerHtml(editorState)).toContain('Ticket detail FIV-0001');
    expect(renderDetailDrawerHtml(editorState)).not.toContain('id="btn-back-to-list"');

    const grouped = groupTicketsByStatus(state.snapshot.tickets);
    expect(
      getVisibleTicketOrder(grouped, KANBAN_STATUS_ORDER, {
        mode: 'list',
        discardedExpanded: false,
        collapsedListGroups: {},
      }),
    ).toEqual(['FIV-0001']);
  });

  it('a newly mounted panel with an old selection in storage shows the list and keeps filters and collapsed groups', () => {
    const state = createInitialPanelState({ surface: 'panel', viewportWidth: 420 });
    state.loading = false;
    state.snapshot = sampleSnapshot();

    const staleStorageState = {
      selectedTicketId: 'FIV-0001',
      proposalsOpen: true,
      collapsedListGroups: { 'in-progress': true },
      filters: {
        phase: 0,
        role: 'builder',
        area: 'all',
        type: 'all',
        priority: 'alta',
        search: '',
      },
    } as unknown as PanelUiState;

    applyUiStatePatch(state, staleStorageState);

    expect(state.selectedTicketId).toBeNull();
    expect(state.proposalsOpen).toBe(false);
    expect(state.collapsedListGroups).toEqual({ 'in-progress': true });
    expect(state.filters.role).toBe('builder');
    expect(state.filters.priority).toBe('alta');
    expect(renderDetailDrawerHtml(state)).toBe('');

    const html = renderBoardHtml(state);
    expect(html).toContain('class="compact-list"');
    // The in-progress group is collapsed from storage, so its row is not shown
    expect(html).not.toContain('Implementar vistas adaptables del plugin');
  });

  it('shows the four sections in the detail, Plan with 3/5 progress and read-only checkboxes, and Log as a timeline', () => {
    const state = createInitialPanelState({ surface: 'panel', viewportWidth: 1000 });
    state.loading = false;
    state.snapshot = sampleSnapshot();
    state.selectedTicketId = 'FIV-0001';

    const drawerHtml = renderDetailDrawerHtml(state);
    expect(drawerHtml).toContain('data-section="spec"');
    expect(drawerHtml).toContain('data-section="plan"');
    expect(drawerHtml).toContain('data-section="log"');
    expect(drawerHtml).toContain('data-section="report"');
    expect(drawerHtml).toContain('3/5');
    expect(drawerHtml).toContain('Progress note');
    expect(drawerHtml).toContain('Checks green.');

    const planBlockMatch = /data-plan-markdown="1">([\s\S]*?)<\/div>/.exec(drawerHtml);
    expect(planBlockMatch?.[1]).toBeTruthy();
    const planCheckboxes = [
      ...(planBlockMatch?.[1] ?? '').matchAll(/<input type="checkbox"[^>]*>/g),
    ];
    expect(planCheckboxes).toHaveLength(5);
    for (const cb of planCheckboxes) {
      expect(cb[0]).toContain('disabled');
    }

    const specBlockMatch = /data-spec-markdown="1">([\s\S]*?)<\/div>/.exec(drawerHtml);
    expect(specBlockMatch?.[1]).toContain('<input type="checkbox"');
    expect(specBlockMatch?.[1]).not.toContain('disabled');
  });

  it('shows the epic chip on the card and the epic id and title in the detail', () => {
    const state = createInitialPanelState({ surface: 'panel', viewportWidth: 960 });
    state.loading = false;
    const snapshot = sampleSnapshot();
    snapshot.epics = [{ id: 'EPIC-01', title: 'Core epics support', status: 'open' }];
    snapshot.tickets[0]!.frontmatter.epic = 'EPIC-01';
    state.snapshot = snapshot;

    const boardHtml = renderBoardHtml(state);
    expect(boardHtml).toContain('class="chip chip-epic"');
    expect(boardHtml).toContain('EPIC-01');
    expect(boardHtml).toContain('EPIC-01: Core epics support');

    state.selectedTicketId = 'FIV-0001';
    const drawerHtml = renderDetailDrawerHtml(state);
    expect(drawerHtml).toContain('EPIC-01');
    expect(drawerHtml).toContain('Core epics support');
  });

  it('shows roles on cards and in the detail, with the roster tool/model as a tooltip', () => {
    const state = createInitialPanelState({ surface: 'panel', viewportWidth: 1200 });
    state.loading = false;
    const snapshot = sampleSnapshot();
    snapshot.config = buildBacklogConfig({
      name: 'loomwork',
      prefix: 'LW',
      areas: ['tools'],
      roster: {
        orchestrator: { tool: 'claude', model: 'claude-opus-5-5' },
        builder: { tool: 'antigravity', model: 'gemini-4-hydrogen-high' },
        solver: { tool: 'claude', model: 'claude-sonnet-5-5' },
        runner: { tool: 'claude', model: 'claude-haiku-5-5' },
        reviewer: { tool: 'claude', model: 'claude-sonnet-5-5', effort: 'high' },
      },
    });
    snapshot.tickets[0]!.frontmatter.role = 'reviewer';
    state.snapshot = snapshot;

    const boardHtml = renderBoardHtml(state);
    expect(boardHtml).toContain('<option value="reviewer"');
    expect(boardHtml).toContain('>Reviewer<');
    expect(boardHtml).toContain(
      'title="Role: reviewer (claude · claude-sonnet-5-5 · effort: high)"',
    );

    state.selectedTicketId = 'FIV-0001';
    const drawerHtml = renderDetailDrawerHtml(state);
    expect(drawerHtml).toContain('Reviewer');
    expect(drawerHtml).toContain('Role: reviewer (claude · claude-sonnet-5-5 · effort: high)');
  });
});
