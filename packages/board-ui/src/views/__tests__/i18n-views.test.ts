import { describe, expect, it } from 'vitest';
import { buildBacklogConfig, getAllowedTransitions, type ActorContext } from '@loomwork/core';
import type { BacklogSnapshot, TicketCardDto } from '../../protocol/index.ts';
import { createInitialPanelState } from '../../state/index.ts';
import { renderBoardHtml } from '../board-view.ts';
import { renderDetailDrawerHtml } from '../detail-drawer.ts';
import { renderModalHtml } from '../modals.ts';
import { renderProposalsTrayHtml } from '../proposals-tray.ts';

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

function makeSnapshot(language: 'en' | 'es'): BacklogSnapshot {
  const config = buildBacklogConfig({
    name: 'loomwork',
    prefix: 'LW',
    language,
    areas: ['cli', 'orca-plugin'],
  });

  const fm1: TicketCardDto['frontmatter'] = {
    id: 'LW-0001',
    title: 'Sample ticket',
    type: 'feature',
    phase: 1,
    area: ['cli'],
    role: 'builder',
    size: 'M',
    priority: 'alta',
    status: 'in-progress',
    deps: [],
    parent: null,
    assignee: null,
    branch: 'feature/sample',
    pr: 12,
    github: null,
    created: { at: '2026-12-08T10:00:00.000Z', by: 'orchestrator' },
    history: [
      { at: '2026-12-08T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
    ],
  };

  const fm2: TicketCardDto['frontmatter'] = {
    ...fm1,
    id: 'LW-0002',
    title: 'Sample proposal',
    status: 'proposed',
    pr: null,
  };

  const byId = new Map([
    [fm1.id, fm1],
    [fm2.id, fm2],
  ]);

  const card1: TicketCardDto = {
    frontmatter: fm1,
    body: '## Spec\n\nBody\n',
    sections: { spec: 'Body', plan: '', log: '', report: '' },
    allowedTransitions: getAllowedTransitions(fm1, OWNER_ACTOR, byId),
    depsInfo: [],
    pendingDepsCount: 0,
    liveAgent: null,
    prStatus: null,
    links: { prUrl: null, worktreeWorkspaceId: null, workerTerminalId: null },
    permissions: { edit: true, comment: true, approve: true, reject: true },
  };

  const card2: TicketCardDto = {
    ...card1,
    frontmatter: fm2,
    allowedTransitions: getAllowedTransitions(fm2, OWNER_ACTOR, byId),
  };

  return {
    status: 'ready',
    backlogDir: '/tmp/repo/.loomwork',
    mainWorktreeDir: '/tmp/repo',
    source: 'workspace',
    language,
    actor: OWNER_ACTOR,
    config,
    tickets: [card1, card2],
    checkIssuesCount: 0,
    updatedAt: '2026-12-08T10:00:00.000Z',
  };
}

function renderAllViews(language: 'en' | 'es'): string {
  const state = createInitialPanelState({ surface: 'panel', viewportWidth: 1280 });
  state.loading = false;
  state.snapshot = makeSnapshot(language);
  state.selectedTicketId = 'LW-0001';
  state.rejectedDrag = {
    ticketId: 'LW-0001',
    from: 'in-progress',
    to: 'ready',
    reason: 'Blocked',
  };

  const board = renderBoardHtml(state);
  const drawer = renderDetailDrawerHtml(state);
  state.modal = { kind: 'create' };
  const createModal = renderModalHtml(state);
  state.proposalsOpen = true;
  const proposals = renderProposalsTrayHtml(state);

  return [board, drawer, createModal, proposals].join('\n');
}

describe('LW-0035 AC3: panel views follow snapshot language (en / es)', () => {
  it('renders board, detail drawer, create modal and proposals tray in English without Spanish labels', () => {
    const html = renderAllViews('en');

    expect(html).not.toContain('Prioridad');
    expect(html).not.toContain('Cancelar');
    expect(html).not.toContain('Aprobar');
    expect(html).not.toContain('Acciones permitidas');
    expect(html).not.toContain('Arrastre rechazado');
    expect(html).not.toContain('Bandeja de propuestas');

    expect(html).toContain('Priority: All');
    expect(html).toContain('Cancel');
    expect(html).toContain('Approve');
    expect(html).toContain('Allowed actions (owner)');
    expect(html).toContain('Drag rejected');
    expect(html).toContain('Proposals tray');
  });

  it('renders board, detail drawer, create modal and proposals tray in Spanish when language is es', () => {
    const html = renderAllViews('es');

    expect(html).toContain('Prioridad');
    expect(html).toContain('Cancelar');
    expect(html).toContain('Aprobar');
    expect(html).toContain('Acciones permitidas');
  });
});
