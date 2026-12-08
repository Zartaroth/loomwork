import { describe, expect, it } from 'vitest';
import {
  buildBacklogConfig,
  evaluateDefinitionOfReady,
  getAllowedTransitions,
  summarizeWip,
  type ActorContext,
  type AllowedTransitionOption,
  type DorReport,
  type TicketFrontmatter,
  type TicketId,
} from '@loomwork/core';
import type { BacklogSnapshot, TicketCardDto } from '../../protocol/index.ts';
import { renderBoardHtml } from '../board-view.ts';
import { renderDetailDrawerHtml } from '../detail-drawer.ts';
import { createInitialPanelState } from '../../state/index.ts';

const OWNER_ACTOR: ActorContext = {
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

function applyDorToTransitions(
  transitions: readonly AllowedTransitionOption[],
  dor: DorReport,
): AllowedTransitionOption[] {
  if (dor.ready) {
    return [...transitions];
  }
  const reason = `Definition of Ready: ${dor.rules
    .filter((r) => !r.ok)
    .map((r) => r.message)
    .join(' ')}`;
  return transitions.map((t) =>
    t.to === 'ready' && t.allowed ? { ...t, allowed: false, reason } : t,
  );
}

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

function card(fm: TicketFrontmatter, spec: string): TicketCardDto {
  const byId = new Map([[fm.id, fm]]);
  const dor = evaluateDefinitionOfReady(fm, spec, CONFIG, byId);
  return {
    frontmatter: fm,
    body: `## Spec\n\n${spec}\n`,
    sections: { spec, plan: '', log: '', report: '' },
    allowedTransitions: applyDorToTransitions(getAllowedTransitions(fm, OWNER_ACTOR, byId), dor),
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

  it('disables the move into ready with the DoR reason', () => {
    const backlogCard = card(frontmatter('LW-0001', 'backlog'), '### Objective\nX');
    const toReady = backlogCard.allowedTransitions.find((t) => t.to === 'ready');
    expect(toReady?.allowed).toBe(false);
    expect(toReady?.reason).toMatch(/Definition of Ready/);
  });
});
