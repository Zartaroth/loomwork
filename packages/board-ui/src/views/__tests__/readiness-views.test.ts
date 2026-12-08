import { describe, expect, it } from 'vitest';
import {
  buildBacklogConfig,
  evaluateDefinitionOfReady,
  getAllowedTransitions,
  summarizeWip,
  type AllowedTransitionOption,
  type TicketFrontmatter,
  type TicketId,
} from '@loomwork/core';
import type { BacklogSnapshot, TicketCardDto } from '../../protocol/index.ts';
import { createInitialPanelState } from '../../state/index.ts';
import { OWNER_ACTOR } from '../../test-support/index.ts';
import { renderBoardHtml } from '../board-view.ts';
import { getColumnDropEvaluation } from '../card-view.ts';
import { renderDetailDrawerHtml } from '../detail-drawer.ts';

const CONFIG = buildBacklogConfig({ name: 'loomwork', prefix: 'LW', areas: ['core'] });

function frontmatter(id: string, status: TicketFrontmatter['status']): TicketFrontmatter {
  return {
    id: id as TicketId,
    title: `Ticket ${id}`,
    type: 'feature',
    phase: 0,
    area: ['core'],
    role: 'builder',
    size: 'M',
    priority: 'media',
    status,
    deps: [],
    parent: null,
    assignee: null,
    branch: null,
    pr: null,
    github: null,
    created: { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator' },
    history: [
      { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
    ],
  };
}

function card(
  fm: TicketFrontmatter,
  spec: string,
  allowedTransitions?: readonly AllowedTransitionOption[],
): TicketCardDto {
  const byId = new Map([[fm.id, fm]]);
  const dor = evaluateDefinitionOfReady(fm, spec, CONFIG, byId);
  return {
    frontmatter: fm,
    body: `## Spec\n\n${spec}\n`,
    sections: { spec, plan: '', log: '', report: '' },
    allowedTransitions: allowedTransitions ?? getAllowedTransitions(fm, OWNER_ACTOR, byId),
    depsInfo: [],
    pendingDepsCount: 0,
    liveAgent: null,
    prStatus: null,
    links: { prUrl: null, worktreeWorkspaceId: null, workerTerminalId: null },
    permissions: { edit: true, comment: true, approve: true, reject: true },
    dor,
  };
}

function snapshot(cards: TicketCardDto[]): BacklogSnapshot {
  return {
    status: 'ready',
    backlogDir: '/tmp/repo/.loomwork',
    mainWorktreeDir: '/tmp/repo',
    source: 'workspace',
    actor: OWNER_ACTOR,
    config: CONFIG,
    tickets: cards,
    checkIssuesCount: 0,
    wip: summarizeWip(
      cards.map((c) => c.frontmatter),
      CONFIG,
    ),
    updatedAt: '2026-12-07T12:00:00.000Z',
  };
}

describe('LW-0007 Definition of Ready and WIP in the panel', () => {
  it('shows WIP active/max in the board header', () => {
    const state = createInitialPanelState({ surface: 'panel', viewportWidth: 1200 });
    state.loading = false;
    state.snapshot = snapshot([
      card(frontmatter('LW-0001', 'in-progress'), ''),
      card(frontmatter('LW-0002', 'planning'), ''),
      card(frontmatter('LW-0003', 'plan-review'), ''),
      card(frontmatter('LW-0004', 'done'), ''),
    ]);
    expect(renderBoardHtml(state)).toContain('WIP 3/4');
  });

  it('badges a ready ticket failing the DoR and lists the failing rules in the detail', () => {
    const state = createInitialPanelState({ surface: 'panel', viewportWidth: 1200 });
    state.loading = false;
    state.snapshot = snapshot([card(frontmatter('LW-0001', 'ready'), '### Objective\nX')]);

    expect(renderBoardHtml(state)).toContain('chip-dor-warn');
    state.selectedTicketId = 'LW-0001';
    const drawer = renderDetailDrawerHtml(state);
    expect(drawer).toContain('Fails the Definition of Ready');
    expect(drawer).toContain('sections:');
    expect(drawer).toContain('done-when:');
  });

  it('renders a DoR-blocked move into ready as disabled in both drop evaluation and the detail drawer', () => {
    const fm = frontmatter('LW-0001', 'backlog');
    const dorReason = 'Definition of Ready: sections: missing Context; done-when: missing AC';
    const baseTransitions = getAllowedTransitions(fm, OWNER_ACTOR, new Map([[fm.id, fm]]));
    const fixtureTransitions = baseTransitions.map((t) =>
      t.to === 'ready' ? { ...t, allowed: false, reason: dorReason } : t,
    );
    const backlogCard = card(fm, '### Objective\nX', fixtureTransitions);

    const dropEval = getColumnDropEvaluation(backlogCard, 'ready');
    expect(dropEval.allowed).toBe(false);
    expect(dropEval.reason).toMatch(/Definition of Ready/);

    const state = createInitialPanelState({ surface: 'panel', viewportWidth: 1200 });
    state.loading = false;
    state.snapshot = snapshot([backlogCard]);
    state.selectedTicketId = 'LW-0001';
    const drawer = renderDetailDrawerHtml(state);
    expect(drawer).toContain('blocked-transition-row');
    expect(drawer).toContain(dorReason);
  });
});
