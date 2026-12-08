import { describe, expect, it } from 'vitest';
import {
  buildBacklogConfig,
  getAllowedTransitions,
  summarizeWip,
  type ActorContext,
  type TicketFrontmatter,
} from '@loomwork/core';
import type { BacklogSnapshot, TicketCardDto } from '../../protocol/index.ts';
import { renderKanbanCard } from '../card-view.ts';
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

const CONFIG = buildBacklogConfig({ name: 'loomwork', prefix: 'LW', areas: ['core'] });

describe('LW-0024 test contract in detail drawer', () => {
  it('shows red commit, contract tests, unlock reason, and last verify result', () => {
    const fm: TicketFrontmatter = {
      id: 'LW-0024',
      title: 'Test contract',
      type: 'feature',
      phase: 1,
      area: ['core'],
      role: 'builder',
      size: 'L',
      priority: 'alta',
      status: 'in-progress',
      deps: [],
      parent: null,
      assignee: null,
      branch: 'feature/core-test-contract',
      pr: null,
      github: null,
      tdd: {
        red: 'abcdef1234567890abcdef1234567890abcdef12',
        tests: ['packages/core/src/a.test.ts', 'packages/core/src/b.test.ts'],
        verified: {
          at: '2026-12-07T14:00:00.000Z',
          ok: true,
          commit: '1234567890abcdef1234567890abcdef12345678',
        },
        unlocks: [
          {
            file: 'packages/core/src/b.test.ts',
            reason: 'Spec clarified',
            at: '2026-12-07T13:30:00.000Z',
            by: 'orchestrator',
          },
        ],
      },
      created: { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator' },
      history: [
        { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
        { at: '2026-12-07T12:00:00.000Z', by: 'worker:builder', action: 'red' },
        { at: '2026-12-07T13:30:00.000Z', by: 'orchestrator', action: 'unlock-test' },
        { at: '2026-12-07T14:00:00.000Z', by: 'worker:builder', action: 'verify' },
      ],
    };

    const card: TicketCardDto = {
      frontmatter: fm,
      body: '## Spec\n\nSpec\n',
      sections: { spec: 'Spec', plan: '', log: '', report: '' },
      allowedTransitions: getAllowedTransitions(fm, OWNER_ACTOR, new Map([[fm.id, fm]])),
      depsInfo: [],
      pendingDepsCount: 0,
      liveAgent: null,
      prStatus: null,
      links: { prUrl: null, worktreeWorkspaceId: null, workerTerminalId: null },
      permissions: { edit: true, comment: true, approve: true, reject: true },
    };

    const snapshot: BacklogSnapshot = {
      status: 'ready',
      backlogDir: '/tmp/repo/.loomwork',
      mainWorktreeDir: '/tmp/repo',
      source: 'workspace',
      actor: OWNER_ACTOR,
      config: CONFIG,
      tickets: [card],
      checkIssuesCount: 0,
      wip: summarizeWip([fm], CONFIG),
      updatedAt: '2026-12-07T14:00:00.000Z',
    };

    const state = createInitialPanelState({ surface: 'panel', viewportWidth: 1200 });
    state.loading = false;
    state.snapshot = snapshot;
    state.selectedTicketId = 'LW-0024';

    const html = renderDetailDrawerHtml(state);
    expect(html).toContain('abcdef1');
    expect(html).toContain('packages/core/src/a.test.ts');
    expect(html).toContain('packages/core/src/b.test.ts');
    expect(html).toContain('unlocked (Spec clarified)');
    expect(html).toContain('verify ok');
    expect(html).toContain('1234567');
  });

  it('marks critical tickets on cards and detail drawer and shows structured red author', () => {
    const configWithCritical = {
      ...buildBacklogConfig({ name: 'loomwork', prefix: 'LW', areas: ['core', 'security'] }),
      tdd: { criticalAreas: ['security'] },
    };

    const critFm: TicketFrontmatter = {
      id: 'LW-0025',
      title: 'Critical ticket',
      type: 'feature',
      phase: 1,
      area: ['security'],
      role: 'builder',
      size: 'L',
      priority: 'alta',
      status: 'in-progress',
      deps: [],
      parent: null,
      assignee: null,
      branch: null,
      pr: null,
      github: null,
      tdd: {
        red: {
          sha: '1122334455667788990011223344556677889900',
          by: 'worker:solver',
          dispatch: 'ctx_solver',
        },
        tests: ['packages/core/src/crit.test.ts'],
      },
      created: { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator' },
      history: [
        { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
      ],
    };

    const overriddenFm: TicketFrontmatter = {
      ...critFm,
      id: 'LW-0026',
      area: ['security'],
      critical: false,
      tdd: undefined,
    };

    const makeCard = (fm: TicketFrontmatter): TicketCardDto => ({
      frontmatter: fm,
      body: '## Spec\n\nSpec\n',
      sections: { spec: 'Spec', plan: '', log: '', report: '' },
      allowedTransitions: getAllowedTransitions(fm, OWNER_ACTOR, new Map([[fm.id, fm]])),
      depsInfo: [],
      pendingDepsCount: 0,
      liveAgent: null,
      prStatus: null,
      links: { prUrl: null, worktreeWorkspaceId: null, workerTerminalId: null },
      permissions: { edit: true, comment: true, approve: true, reject: true },
    });

    const critCard = makeCard(critFm);
    const overriddenCard = makeCard(overriddenFm);

    const state = createInitialPanelState({ surface: 'panel', viewportWidth: 1200 });
    state.loading = false;
    state.snapshot = {
      status: 'ready',
      backlogDir: '/tmp/repo/.loomwork',
      mainWorktreeDir: '/tmp/repo',
      source: 'workspace',
      actor: OWNER_ACTOR,
      config: configWithCritical,
      tickets: [critCard, overriddenCard],
      checkIssuesCount: 0,
      wip: summarizeWip([critFm, overriddenFm], configWithCritical),
      updatedAt: '2026-12-07T14:00:00.000Z',
    };
    state.selectedTicketId = 'LW-0025';

    expect(renderKanbanCard(critCard, state)).toContain('chip-critical');
    expect(renderKanbanCard(overriddenCard, state)).not.toContain('chip-critical');

    const drawerHtml = renderDetailDrawerHtml(state);
    expect(drawerHtml).toContain('chip-critical');
    expect(drawerHtml).toContain('1122334');
    expect(drawerHtml).toContain('worker:solver');
    expect(drawerHtml).toContain('ctx_solver');
  });
});
