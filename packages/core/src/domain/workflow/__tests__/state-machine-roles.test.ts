import { describe, expect, it } from 'vitest';
import type { ActorContext, TicketFrontmatter, TicketStatus } from '../../index.ts';
import { canActorPerformAction, evaluateTransition } from '../permissions.ts';

function makeTicket(
  status: TicketStatus,
  overrides: Partial<TicketFrontmatter> = {},
): TicketFrontmatter {
  return {
    id: 'LW-0010',
    title: 'Test ticket',
    type: 'feature',
    phase: 1,
    area: ['core'],
    role: 'builder',
    size: 'M',
    priority: 'media',
    status,
    deps: [],
    parent: null,
    assignee: { dispatch: 'ctx_worker-1', session: 'sess-worker-1' },
    branch: 'feature/test',
    pr: null,
    github: null,
    created: { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator' },
    history: [
      { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
    ],
    ...overrides,
  };
}

describe('AC3: generic roles permission matrix', () => {
  const actor = (role: string, actorName: string, id?: string) =>
    ({
      role,
      tier: role === 'worker' ? actorName.slice(7) : null,
      actor: actorName,
      ownedTicketId: null,
      rule: 'override',
      worktree: null,
      sessionId: id ?? null,
      dispatchId: id ? `ctx_${id}` : null,
      terminalHandle: null,
      orcaAgent: null,
      reason: 't',
    }) as unknown as ActorContext;
  const [OWNER, ORCH, W_OWN, W_OTHER, SYS] = [
    actor('owner', 'owner'),
    actor('orchestrator', 'orchestrator'),
    actor('worker', 'worker:builder', 'worker-1'),
    actor('worker', 'worker:reviewer', 'worker-2'),
    actor('system', 'system'),
  ];
  const gTicket = (status: TicketStatus, size: 'S' | 'M' | 'L' | 'XL' = 'M') =>
    ({
      ...makeTicket(status, { size, assignee: { dispatch: 'ctx_worker-1', session: 'worker-1' } }),
      role: 'builder',
    }) as unknown as TicketFrontmatter;

  it('enforces §4.4 permissions for owner, orchestrator, worker:<tier>, and system', () => {
    const owned = gTicket('in-progress');
    for (const act of ['create', 'epic', 'plan-approve'] as const) {
      expect(canActorPerformAction(act, OWNER).allowed).toBe(true);
      expect(canActorPerformAction(act, ORCH).allowed).toBe(true);
      expect(canActorPerformAction(act, W_OWN).allowed).toBe(false);
    }
    expect(canActorPerformAction('create', SYS).allowed).toBe(false);
    expect(canActorPerformAction('propose', OWNER, owned).allowed).toBe(true);
    expect(canActorPerformAction('propose', ORCH, owned).allowed).toBe(true);
    expect(canActorPerformAction('propose', W_OWN, owned).allowed).toBe(true);
    expect(canActorPerformAction('propose', W_OTHER, owned).allowed).toBe(false);
    expect(evaluateTransition(gTicket('ready'), 'planning', W_OWN).allowed).toBe(true);
    expect(evaluateTransition(gTicket('ready'), 'planning', W_OTHER).allowed).toBe(false);
    expect(evaluateTransition(gTicket('plan-review', 'L'), 'in-progress', OWNER).allowed).toBe(
      true,
    );
    expect(evaluateTransition(gTicket('plan-review', 'L'), 'in-progress', ORCH).allowed).toBe(true);
    expect(evaluateTransition(gTicket('plan-review', 'L'), 'in-progress', W_OWN).allowed).toBe(
      false,
    );
    expect(evaluateTransition(gTicket('in-review'), 'done', OWNER).allowed).toBe(true);
    expect(evaluateTransition(gTicket('in-review'), 'done', SYS).allowed).toBe(true);
    expect(evaluateTransition(gTicket('in-review'), 'done', ORCH).allowed).toBe(false);
    expect(evaluateTransition(gTicket('in-review'), 'done', W_OWN).allowed).toBe(false);
    expect(evaluateTransition(owned, 'done', OWNER).allowed).toBe(true);
    expect(evaluateTransition(owned, 'done', SYS).allowed).toBe(false);
    expect(evaluateTransition(owned, 'done', ORCH).allowed).toBe(false);
  });
});
