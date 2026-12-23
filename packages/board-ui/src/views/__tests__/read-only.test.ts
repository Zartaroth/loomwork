import { describe, expect, it } from 'vitest';
import {
  buildBacklogConfig,
  getAllowedTransitions,
  summarizeWip,
  type TicketFrontmatter,
} from '@loomwork/core';
import type { BacklogSnapshot, TicketCardDto } from '../../protocol/index.ts';
import { createInitialPanelState } from '../../state/index.ts';
import { OWNER_ACTOR } from '../../test-support/index.ts';
import { renderBoardHtml } from '../board-view.ts';
import { renderDetailDrawerHtml } from '../detail-drawer.ts';
import { renderProposalsTrayHtml } from '../proposals-tray.ts';

const CONFIG = buildBacklogConfig({ name: 'loomwork', prefix: 'LW', areas: ['core'] });

function makeCard(id: string, status: TicketFrontmatter['status']): TicketCardDto {
  const fm: TicketFrontmatter = {
    id: id as TicketFrontmatter['id'],
    title: `Ticket ${id}`,
    type: 'feature',
    phase: 1,
    area: ['core'],
    role: 'builder',
    size: 'M',
    priority: 'alta',
    status,
    deps: [],
    parent: null,
    assignee: null,
    branch: null,
    pr: null,
    github: null,
    created: { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator' },
    history: [{ at: '2026-12-07T10:00:00.000Z', by: 'orchestrator', action: 'create', to: status }],
  };
  return {
    frontmatter: fm,
    body: '',
    sections: { spec: '- [ ] AC1 — works', plan: '', log: '', report: '' },
    allowedTransitions: getAllowedTransitions(fm, OWNER_ACTOR, new Map([[fm.id, fm]])),
    depsInfo: [],
    pendingDepsCount: 0,
    liveAgent: null,
    prStatus: null,
    links: { prUrl: null, worktreeWorkspaceId: null, workerTerminalId: null },
    permissions: { edit: true, comment: true, approve: true, reject: true },
  };
}

function makeState(readOnly: boolean) {
  const cards = [makeCard('LW-0001', 'backlog'), makeCard('LW-0002', 'proposed')];
  const snapshot: BacklogSnapshot = {
    status: 'ready',
    backlogDir: null,
    mainWorktreeDir: null,
    source: 'workspace',
    actor: OWNER_ACTOR,
    config: CONFIG,
    tickets: cards,
    checkIssuesCount: 0,
    wip: summarizeWip(
      cards.map((c) => c.frontmatter),
      CONFIG,
    ),
    updatedAt: '2026-12-07T14:00:00.000Z',
  };
  const state = createInitialPanelState({ surface: 'panel', viewportWidth: 1400, readOnly });
  state.loading = false;
  state.snapshot = snapshot;
  state.selectedTicketId = 'LW-0001';
  state.proposalsOpen = true;
  return state;
}

describe('LW-0023 read-only flag', () => {
  it('keeps every writing control when the flag is off (the local board)', () => {
    const state = makeState(false);
    const board = renderBoardHtml(state);
    expect(board).toContain('id="btn-new-ticket"');
    expect(board).toContain('draggable="true"');
    const drawer = renderDetailDrawerHtml(state);
    expect(drawer).toContain('id="btn-edit-ticket"');
    expect(drawer).toContain('id="comment-form"');
    expect(drawer).toContain('data-transition-to');
    expect(renderProposalsTrayHtml(state)).toContain('data-proposal-approve');
  });

  it('hides drag and drop, buttons and forms when the flag is on', () => {
    const state = makeState(true);
    const board = renderBoardHtml(state);
    expect(board).not.toContain('id="btn-new-ticket"');
    expect(board).not.toContain('draggable="true"');
    expect(board).toContain('Ticket LW-0001');
    const drawer = renderDetailDrawerHtml(state);
    expect(drawer).not.toContain('id="btn-edit-ticket"');
    expect(drawer).not.toContain('id="comment-form"');
    expect(drawer).not.toContain('data-transition-to');
    expect(drawer).toMatch(/data-checklist-index="0"[^>]*disabled/);
    const tray = renderProposalsTrayHtml(state);
    expect(tray).not.toContain('data-proposal-approve');
    expect(tray).not.toContain('data-proposal-convert');
    expect(tray).not.toContain('data-proposal-reject');
    expect(tray).toContain('data-open-ticket');
  });
});
