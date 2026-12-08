import { describe, expect, it } from 'vitest';
import type { TicketFrontmatter } from '../../../vendor/backlog-core.d.mts';
import type { WorkspaceListItem } from '../../types/orca-api.ts';
import {
  agentEventToRecord,
  agentSummaryToRecord,
  normalizeBranchRef,
  resolveTicketLinks,
  resolveTicketLiveAgent,
  translateAgentState,
} from '../agent-status.ts';

function makeTicket(overrides: Partial<TicketFrontmatter> = {}): TicketFrontmatter {
  return {
    id: 'FIV-0003',
    title: 'Plugin de Orca',
    type: 'feature',
    phase: 0,
    area: ['tools'],
    role: 'builder',
    size: 'XL',
    priority: 'alta',
    status: 'in-progress',
    deps: [],
    parent: null,
    assignee: { dispatch: 'ctx_123', session: 'sess_abc' },
    branch: 'Zartaroth/backlog-orca-plugin',
    pr: 42,
    github: null,
    created: { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator' },
    history: [],
    ...overrides,
  };
}

const WORKSPACES: WorkspaceListItem[] = [
  {
    id: 'ws_1',
    kind: 'worktree',
    name: 'backlog-orca-plugin',
    path: '/tmp/wt',
    branch: 'refs/heads/Zartaroth/backlog-orca-plugin',
    hostId: 'local',
    status: {
      state: 'working',
      unread: false,
      terminalCount: 1,
      lastActivityAt: 1000,
    },
  },
];

describe('translateAgentState', () => {
  it('maps all Orca states to the board labels and their visual tone', () => {
    expect(translateAgentState('working')).toEqual({
      state: 'working',
      label: 'Working',
      tone: 'accent',
      pulse: true,
    });
    expect(translateAgentState('waiting')).toEqual({
      state: 'waiting',
      label: 'Waiting',
      tone: 'warning',
      pulse: false,
    });
    expect(translateAgentState('blocked')).toEqual({
      state: 'blocked',
      label: 'Blocked',
      tone: 'danger',
      pulse: false,
    });
    expect(translateAgentState('permission')).toEqual({
      state: 'blocked',
      label: 'Blocked',
      tone: 'danger',
      pulse: false,
    });
    expect(translateAgentState('done')).toEqual({
      state: 'done',
      label: 'Done',
      tone: 'success',
      pulse: false,
    });
  });
});

describe('resolveTicketLiveAgent y resolveTicketLinks', () => {
  it('normaliza referencias refs/heads/*', () => {
    expect(normalizeBranchRef('refs/heads/feature/x')).toBe('feature/x');
    expect(normalizeBranchRef('develop')).toBe('develop');
    expect(normalizeBranchRef(null)).toBeNull();
  });

  it('matches by sessionId with priority over branch and picks the most recent event', () => {
    const ticket = makeTicket();
    const records = [
      agentSummaryToRecord(
        {
          terminalId: 'term_1',
          title: 'Agy',
          agent: 'antigravity',
          state: 'working',
          stateStartedAt: 100,
          sessionId: 'sess_abc',
        },
        'ws_1',
      ),
      agentEventToRecord({
        workspaceId: 'ws_1',
        paneKey: 'pane_1',
        terminalId: 'term_1',
        title: 'Agy',
        state: 'waiting',
        receivedAt: 500,
        sessionId: 'sess_abc',
      }),
    ];

    const live = resolveTicketLiveAgent(ticket, records, WORKSPACES);
    expect(live).toEqual({
      state: 'waiting',
      label: 'Waiting',
      tone: 'warning',
      pulse: false,
      terminalId: 'term_1',
      sessionId: 'sess_abc',
      workspaceId: 'ws_1',
      title: 'Agy',
      updatedAt: 500,
    });

    expect(
      resolveTicketLinks(
        ticket,
        live,
        WORKSPACES,
        'https://github.com/Zartaroth/fivold-platform',
        null,
      ),
    ).toEqual({
      prUrl: 'https://github.com/Zartaroth/fivold-platform/pull/42',
      worktreeWorkspaceId: 'ws_1',
      workerTerminalId: 'term_1',
    });
  });

  it('uses the workspace status when there is no direct session record', () => {
    const ticket = makeTicket({ assignee: null });
    const live = resolveTicketLiveAgent(ticket, [], WORKSPACES);
    expect(live?.state).toBe('working');
    expect(live?.workspaceId).toBe('ws_1');
  });

  it('shows no live status for tickets in done or discarded', () => {
    const records = [
      agentSummaryToRecord(
        {
          terminalId: 'term_1',
          title: 'Agy',
          agent: 'antigravity',
          state: 'working',
          stateStartedAt: 100,
          sessionId: 'sess_abc',
        },
        'ws_1',
      ),
    ];

    expect(resolveTicketLiveAgent(makeTicket({ status: 'done' }), records, WORKSPACES)).toBeNull();
    expect(
      resolveTicketLiveAgent(makeTicket({ status: 'discarded' }), records, WORKSPACES),
    ).toBeNull();
  });
});
