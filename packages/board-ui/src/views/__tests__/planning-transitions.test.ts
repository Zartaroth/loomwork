import { describe, expect, it } from 'vitest';
import {
  buildBacklogConfig,
  getAllowedTransitions,
  type ActorContext,
  type TicketFrontmatter,
  type TicketStatus,
} from '../../../../vendor/backlog-core.mjs';
import { KANBAN_STATUS_ORDER } from '../../../domain/index.ts';
import type { BacklogSnapshot, TicketCardDto } from '../../../protocol.ts';
import { renderBoardHtml } from '../board-view.ts';
import { getColumnDropEvaluation } from '../card-view.ts';
import { renderDetailDrawerHtml } from '../detail-drawer.ts';
import { createInitialPanelState } from '../../state.ts';

const TITULAR_ACTOR: ActorContext = {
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
};

const WORKER_OWN_ACTOR: ActorContext = {
  role: 'worker',
  tier: 'builder',
  actor: 'worker:builder',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: 'sess_1',
  dispatchId: 'ctx_1',
  terminalHandle: 'structworker_1',
  orcaAgent: 'antigravity/gemini-4-hydrogen',
  reason: 'test',
};

function makePlanningCard(
  size: TicketFrontmatter['size'],
  actor: ActorContext,
): { card: TicketCardDto; expectedAllowed: TicketStatus[] } {
  const fm: TicketFrontmatter = {
    id: 'LW-0010',
    title: 'Planning ticket',
    type: 'feature',
    phase: 1,
    area: ['core'],
    role: 'builder',
    size,
    priority: 'alta',
    status: 'planning',
    deps: [],
    parent: null,
    assignee: { dispatch: 'ctx_1', session: 'sess_1' },
    branch: 'feature/planning',
    pr: null,
    github: null,
    created: { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator' },
    history: [
      { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
    ],
  };

  const allowedTransitions = getAllowedTransitions(fm, actor);
  const expectedAllowed = allowedTransitions.filter((t) => t.allowed).map((t) => t.to);

  const card: TicketCardDto = {
    frontmatter: fm,
    body: '## Plan\n- [ ] T1 Step 1\n',
    sections: { spec: '', plan: '- [ ] T1 Step 1', log: '', report: '' },
    allowedTransitions,
    depsInfo: [],
    pendingDepsCount: 0,
    liveAgent: null,
    prStatus: null,
    links: { prUrl: null, worktreeWorkspaceId: null, workerTerminalId: null },
    permissions: {
      edit: actor.role !== 'worker',
      comment: true,
      approve: actor.role !== 'worker',
      reject: actor.role !== 'worker',
    },
  };

  return { card, expectedAllowed };
}

function makeSnapshot(cards: TicketCardDto[], language: string): BacklogSnapshot {
  return {
    status: 'ready',
    backlogDir: '/tmp/repo/.loomwork',
    mainWorktreeDir: '/tmp/repo',
    source: 'workspace',
    actor: TITULAR_ACTOR,
    config: buildBacklogConfig({ name: 'loomwork', prefix: 'LW', language, areas: ['core'] }),
    tickets: cards,
    checkIssuesCount: 0,
    updatedAt: '2026-12-03T12:00:00.000Z',
  };
}

function extractTransitionButtonTargets(drawerHtml: string): string[] {
  return [...drawerHtml.matchAll(/data-transition-to="([^"]+)"/g)].map((m) => m[1] ?? '');
}

describe('AC4 & AC3 (plugin): planning transitions and localized columns', () => {
  it('offers exactly the transitions core allows for an owner and a worker on its own ticket in planning', () => {
    for (const [actorLabel, actor, size, expected] of [
      ['owner M', TITULAR_ACTOR, 'M', ['in-progress', 'ready', 'discarded']],
      ['owner L', TITULAR_ACTOR, 'L', ['plan-review', 'ready', 'discarded']],
      ['worker own M', WORKER_OWN_ACTOR, 'M', ['in-progress']],
      ['worker own L', WORKER_OWN_ACTOR, 'L', ['plan-review']],
    ] as const) {
      const { card, expectedAllowed } = makePlanningCard(size, actor);
      expect(expectedAllowed, actorLabel).toEqual([...expected]);

      const state = createInitialPanelState({ surface: 'panel', viewportWidth: 1200 });
      state.loading = false;
      state.snapshot = makeSnapshot([card], 'en');
      state.selectedTicketId = card.frontmatter.id;

      const drawerHtml = renderDetailDrawerHtml(state);
      expect(extractTransitionButtonTargets(drawerHtml), actorLabel).toEqual([...expected]);

      const dragAllowedTargets = KANBAN_STATUS_ORDER.filter(
        (status) => getColumnDropEvaluation(card, status).allowed,
      );
      expect([...dragAllowedTargets].sort(), `${actorLabel} drag targets`).toEqual(
        [...expected].sort(),
      );
    }
  });

  it('renders column labels in Spanish for language: es and English for en or unsupported languages', () => {
    const { card } = makePlanningCard('M', TITULAR_ACTOR);

    const esState = createInitialPanelState({ surface: 'panel', viewportWidth: 1400 });
    esState.loading = false;
    esState.snapshot = makeSnapshot([card], 'es');
    const esHtml = renderBoardHtml(esState);
    expect(esHtml).toContain('Planificando');
    expect(esHtml).toContain('Revisión del plan');
    expect(esHtml).toContain('En curso');

    for (const lang of ['en', 'fr']) {
      const enState = createInitialPanelState({ surface: 'panel', viewportWidth: 1400 });
      enState.loading = false;
      enState.snapshot = makeSnapshot([card], lang);
      const enHtml = renderBoardHtml(enState);
      expect(enHtml).toContain('Planning');
      expect(enHtml).toContain('Plan review');
      expect(enHtml).toContain('In progress');
    }
  });
});
