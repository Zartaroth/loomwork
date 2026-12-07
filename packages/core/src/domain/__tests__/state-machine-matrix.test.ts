import { describe, expect, it } from 'vitest';
import {
  canActorPerformAction,
  evaluateTransition,
  getAllowedTransitions,
} from '../permissions.ts';
import {
  TICKET_STATUSES,
  type ActorContext,
  type TicketFrontmatter,
  type TicketId,
  type TicketStatus,
} from '../types.ts';

const TITULAR: ActorContext = {
  role: 'titular',
  actor: 'titular',
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'test',
};

const OPUS: ActorContext = {
  role: 'opus',
  actor: 'opus',
  sessionId: 'sess-opus',
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: 'claude/claude-opus-5-5',
  reason: 'test',
};

const WORKER_OWN: ActorContext = {
  role: 'worker',
  actor: 'agy',
  sessionId: 'sess-worker-1',
  dispatchId: 'ctx_worker_1',
  terminalHandle: 'structworker_1',
  orcaAgent: 'antigravity/gemini-4-hydrogen',
  reason: 'test',
};

const WORKER_OTHER: ActorContext = {
  role: 'worker',
  actor: 'sonnet',
  sessionId: 'sess-worker-2',
  dispatchId: 'ctx_worker_2',
  terminalHandle: 'structworker_2',
  orcaAgent: 'claude/claude-sonnet-5-5',
  reason: 'test',
};

const SISTEMA: ActorContext = {
  role: 'sistema',
  actor: 'sistema',
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'sync',
};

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
    agent: 'agy',
    size: 'M',
    priority: 'media',
    status,
    deps: [],
    parent: null,
    assignee: { dispatch: 'ctx_worker_1', session: 'sess-worker-1' },
    branch: 'feature/test',
    pr: null,
    github: null,
    created: { at: '2026-12-03T10:00:00.000Z', by: 'opus' },
    history: [{ at: '2026-12-03T10:00:00.000Z', by: 'opus', action: 'create', to: 'backlog' }],
    ...overrides,
  };
}

describe('AC1: English state ids, planning states, and permission matrix', () => {
  it('declares the 10 English states in canonical order', () => {
    expect(TICKET_STATUSES).toEqual([
      'proposed',
      'backlog',
      'ready',
      'planning',
      'plan-review',
      'in-progress',
      'blocked',
      'in-review',
      'done',
      'discarded',
    ]);
  });

  it('covers non-transition actions (create, propose, edit, assign, comment, plan actions)', () => {
    const ownedTicket = makeTicket('in-progress');

    expect(canActorPerformAction('create', TITULAR).allowed).toBe(true);
    expect(canActorPerformAction('create', OPUS).allowed).toBe(true);
    expect(canActorPerformAction('create', WORKER_OWN).allowed).toBe(false);

    expect(canActorPerformAction('propose', TITULAR, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('propose', OPUS, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('propose', WORKER_OWN, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('propose', WORKER_OTHER, ownedTicket).allowed).toBe(false);

    expect(canActorPerformAction('edit', TITULAR, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('edit', OPUS, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('edit', WORKER_OWN, ownedTicket).allowed).toBe(false);

    expect(canActorPerformAction('assign', TITULAR, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('assign', OPUS, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('assign', WORKER_OWN, ownedTicket).allowed).toBe(false);

    expect(canActorPerformAction('comment', TITULAR, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('comment', OPUS, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('comment', WORKER_OWN, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('comment', WORKER_OTHER, ownedTicket).allowed).toBe(false);

    const planningTicket = makeTicket('planning');
    expect(canActorPerformAction('plan-submit', TITULAR, planningTicket).allowed).toBe(true);
    expect(canActorPerformAction('plan-submit', OPUS, planningTicket).allowed).toBe(true);
    expect(canActorPerformAction('plan-submit', WORKER_OWN, planningTicket).allowed).toBe(true);
    expect(canActorPerformAction('plan-submit', WORKER_OTHER, planningTicket).allowed).toBe(false);

    expect(canActorPerformAction('plan-approve', TITULAR).allowed).toBe(true);
    expect(canActorPerformAction('plan-approve', OPUS).allowed).toBe(true);
    expect(canActorPerformAction('plan-approve', WORKER_OWN).allowed).toBe(false);

    expect(canActorPerformAction('plan-reject', TITULAR).allowed).toBe(true);
    expect(canActorPerformAction('plan-reject', OPUS).allowed).toBe(true);
    expect(canActorPerformAction('plan-reject', WORKER_OWN).allowed).toBe(false);
  });

  it('covers proposed -> backlog / discarded and backlog <-> ready', () => {
    const proposed = makeTicket('proposed');
    expect(evaluateTransition(proposed, 'backlog', TITULAR).allowed).toBe(true);
    expect(evaluateTransition(proposed, 'backlog', OPUS).allowed).toBe(true);
    expect(evaluateTransition(proposed, 'backlog', WORKER_OWN).allowed).toBe(false);
    expect(evaluateTransition(proposed, 'backlog', SISTEMA).allowed).toBe(false);

    expect(evaluateTransition(proposed, 'discarded', TITULAR, { reason: 'dup' }).allowed).toBe(
      true,
    );
    expect(evaluateTransition(proposed, 'discarded', OPUS, { reason: 'out' }).allowed).toBe(true);
    expect(evaluateTransition(proposed, 'discarded', OPUS).allowed).toBe(false);
    expect(evaluateTransition(proposed, 'discarded', WORKER_OWN, { reason: 'x' }).allowed).toBe(
      false,
    );

    const ready = makeTicket('ready');
    expect(evaluateTransition(ready, 'backlog', TITULAR).allowed).toBe(true);
    expect(evaluateTransition(ready, 'backlog', OPUS).allowed).toBe(true);
    expect(evaluateTransition(ready, 'backlog', WORKER_OWN).allowed).toBe(false);
  });

  it('covers ready -> planning (start) and refuses direct ready -> in-progress', () => {
    const ready = makeTicket('ready');
    expect(evaluateTransition(ready, 'planning', TITULAR).allowed).toBe(true);
    expect(evaluateTransition(ready, 'planning', OPUS).allowed).toBe(true);
    expect(evaluateTransition(ready, 'planning', WORKER_OWN).allowed).toBe(true);
    expect(evaluateTransition(ready, 'planning', WORKER_OTHER).allowed).toBe(false);
    expect(evaluateTransition(ready, 'planning', SISTEMA).allowed).toBe(false);

    expect(evaluateTransition(ready, 'in-progress', TITULAR).allowed).toBe(false);
    expect(evaluateTransition(ready, 'in-progress', OPUS).allowed).toBe(false);
    expect(evaluateTransition(ready, 'in-progress', WORKER_OWN).allowed).toBe(false);
  });

  it('covers planning -> plan-review (L/XL) and planning -> in-progress (S/M) for plan-submit', () => {
    for (const size of ['L', 'XL'] as const) {
      const ticket = makeTicket('planning', { size });
      expect(evaluateTransition(ticket, 'plan-review', TITULAR).allowed).toBe(true);
      expect(evaluateTransition(ticket, 'plan-review', OPUS).allowed).toBe(true);
      expect(evaluateTransition(ticket, 'plan-review', WORKER_OWN).allowed).toBe(true);
      expect(evaluateTransition(ticket, 'plan-review', WORKER_OTHER).allowed).toBe(false);
      expect(evaluateTransition(ticket, 'plan-review', SISTEMA).allowed).toBe(false);

      expect(evaluateTransition(ticket, 'in-progress', TITULAR).allowed).toBe(false);
      expect(evaluateTransition(ticket, 'in-progress', OPUS).allowed).toBe(false);
      expect(evaluateTransition(ticket, 'in-progress', WORKER_OWN).allowed).toBe(false);
    }

    for (const size of ['S', 'M'] as const) {
      const ticket = makeTicket('planning', { size });
      expect(evaluateTransition(ticket, 'in-progress', TITULAR).allowed).toBe(true);
      expect(evaluateTransition(ticket, 'in-progress', OPUS).allowed).toBe(true);
      expect(evaluateTransition(ticket, 'in-progress', WORKER_OWN).allowed).toBe(true);
      expect(evaluateTransition(ticket, 'in-progress', WORKER_OTHER).allowed).toBe(false);
      expect(evaluateTransition(ticket, 'in-progress', SISTEMA).allowed).toBe(false);

      expect(evaluateTransition(ticket, 'plan-review', TITULAR).allowed).toBe(false);
      expect(evaluateTransition(ticket, 'plan-review', OPUS).allowed).toBe(false);
      expect(evaluateTransition(ticket, 'plan-review', WORKER_OWN).allowed).toBe(false);
    }
  });

  it('covers plan-review -> in-progress (plan-approve) and plan-review -> planning (plan-reject)', () => {
    const planReview = makeTicket('plan-review', { size: 'L' });

    expect(evaluateTransition(planReview, 'in-progress', TITULAR).allowed).toBe(true);
    expect(evaluateTransition(planReview, 'in-progress', OPUS).allowed).toBe(true);
    expect(evaluateTransition(planReview, 'in-progress', WORKER_OWN).allowed).toBe(false);
    expect(evaluateTransition(planReview, 'in-progress', WORKER_OTHER).allowed).toBe(false);
    expect(evaluateTransition(planReview, 'in-progress', SISTEMA).allowed).toBe(false);

    expect(
      evaluateTransition(planReview, 'planning', TITULAR, { reason: 'missing tests' }).allowed,
    ).toBe(true);
    expect(
      evaluateTransition(planReview, 'planning', OPUS, { reason: 'split scope' }).allowed,
    ).toBe(true);
    expect(evaluateTransition(planReview, 'planning', TITULAR).allowed).toBe(false);
    expect(evaluateTransition(planReview, 'planning', OPUS, { reason: '   ' }).allowed).toBe(false);
    expect(evaluateTransition(planReview, 'planning', WORKER_OWN, { reason: 'x' }).allowed).toBe(
      false,
    );
    expect(evaluateTransition(planReview, 'planning', SISTEMA, { reason: 'x' }).allowed).toBe(
      false,
    );
  });

  it('covers unassign (planning, plan-review, in-progress, blocked -> ready) with reason and clearsAssignee', () => {
    for (const fromStatus of ['planning', 'plan-review', 'in-progress', 'blocked'] as const) {
      const ticket = makeTicket(fromStatus);
      const titularOk = evaluateTransition(ticket, 'ready', TITULAR, { reason: 'reassign' });
      expect(titularOk.allowed).toBe(true);
      if (titularOk.allowed) {
        expect(titularOk.spec.clearsAssignee).toBe(true);
      }

      const opusOk = evaluateTransition(ticket, 'ready', OPUS, { reason: 'handoff' });
      expect(opusOk.allowed).toBe(true);
      if (opusOk.allowed) {
        expect(opusOk.spec.clearsAssignee).toBe(true);
      }

      expect(evaluateTransition(ticket, 'ready', TITULAR).allowed).toBe(false);
      expect(evaluateTransition(ticket, 'ready', OPUS, { reason: '' }).allowed).toBe(false);
      expect(evaluateTransition(ticket, 'ready', WORKER_OWN, { reason: 'x' }).allowed).toBe(false);
      expect(evaluateTransition(ticket, 'ready', WORKER_OTHER, { reason: 'x' }).allowed).toBe(
        false,
      );
      expect(evaluateTransition(ticket, 'ready', SISTEMA, { reason: 'x' }).allowed).toBe(false);
    }
  });

  it('covers block, unblock, review and request-changes', () => {
    const inProgress = makeTicket('in-progress');
    expect(evaluateTransition(inProgress, 'blocked', TITULAR, { reason: 'waiting' }).allowed).toBe(
      true,
    );
    expect(evaluateTransition(inProgress, 'blocked', OPUS, { reason: 'waiting' }).allowed).toBe(
      true,
    );
    expect(
      evaluateTransition(inProgress, 'blocked', WORKER_OWN, { reason: 'waiting' }).allowed,
    ).toBe(true);
    expect(evaluateTransition(inProgress, 'blocked', WORKER_OWN).allowed).toBe(false);
    expect(
      evaluateTransition(inProgress, 'blocked', WORKER_OTHER, { reason: 'waiting' }).allowed,
    ).toBe(false);

    const blocked = makeTicket('blocked');
    expect(evaluateTransition(blocked, 'in-progress', TITULAR).allowed).toBe(true);
    expect(evaluateTransition(blocked, 'in-progress', OPUS).allowed).toBe(true);
    expect(evaluateTransition(blocked, 'in-progress', WORKER_OWN).allowed).toBe(true);
    expect(evaluateTransition(blocked, 'in-progress', WORKER_OTHER).allowed).toBe(false);

    expect(evaluateTransition(inProgress, 'in-review', TITULAR, { pr: 12 }).allowed).toBe(true);
    expect(evaluateTransition(inProgress, 'in-review', OPUS, { pr: 12 }).allowed).toBe(true);
    expect(evaluateTransition(inProgress, 'in-review', WORKER_OWN, { pr: 12 }).allowed).toBe(true);
    expect(evaluateTransition(inProgress, 'in-review', WORKER_OWN).allowed).toBe(false);
    expect(evaluateTransition(inProgress, 'in-review', WORKER_OTHER, { pr: 12 }).allowed).toBe(
      false,
    );

    const inReview = makeTicket('in-review', { pr: 12 });
    expect(evaluateTransition(inReview, 'in-progress', TITULAR, { reason: 'fixes' }).allowed).toBe(
      true,
    );
    expect(evaluateTransition(inReview, 'in-progress', OPUS, { reason: 'fixes' }).allowed).toBe(
      true,
    );
    expect(evaluateTransition(inReview, 'in-progress', OPUS).allowed).toBe(false);
    expect(
      evaluateTransition(inReview, 'in-progress', WORKER_OWN, { reason: 'fixes' }).allowed,
    ).toBe(false);
    expect(evaluateTransition(inReview, 'in-progress', SISTEMA, { reason: 'fixes' }).allowed).toBe(
      false,
    );
  });

  it('covers complete (in-progress/in-review -> done), discard and reopen', () => {
    const inReview = makeTicket('in-review', { pr: 4 });
    expect(evaluateTransition(inReview, 'done', TITULAR).allowed).toBe(true);
    expect(evaluateTransition(inReview, 'done', SISTEMA).allowed).toBe(true);
    expect(evaluateTransition(inReview, 'done', OPUS).allowed).toBe(false);
    expect(evaluateTransition(inReview, 'done', WORKER_OWN).allowed).toBe(false);

    const inProgress = makeTicket('in-progress');
    expect(evaluateTransition(inProgress, 'done', TITULAR).allowed).toBe(true);
    expect(evaluateTransition(inProgress, 'done', SISTEMA).allowed).toBe(false);
    expect(evaluateTransition(inProgress, 'done', OPUS).allowed).toBe(false);
    expect(evaluateTransition(inProgress, 'done', WORKER_OWN).allowed).toBe(false);

    for (const invalidFrom of [
      'proposed',
      'backlog',
      'ready',
      'planning',
      'plan-review',
      'blocked',
      'discarded',
    ] as const) {
      expect(evaluateTransition(makeTicket(invalidFrom), 'done', TITULAR).allowed).toBe(false);
    }

    for (const active of [
      'backlog',
      'ready',
      'planning',
      'plan-review',
      'in-progress',
      'blocked',
      'in-review',
    ] as const) {
      const t = makeTicket(active);
      expect(evaluateTransition(t, 'discarded', TITULAR, { reason: 'obsolete' }).allowed).toBe(
        true,
      );
      expect(evaluateTransition(t, 'discarded', OPUS, { reason: 'obsolete' }).allowed).toBe(true);
      expect(evaluateTransition(t, 'discarded', OPUS).allowed).toBe(false);
      expect(evaluateTransition(t, 'discarded', WORKER_OWN, { reason: 'obsolete' }).allowed).toBe(
        false,
      );
    }

    const discarded = makeTicket('discarded');
    expect(evaluateTransition(discarded, 'backlog', TITULAR, { reason: 'reopen' }).allowed).toBe(
      true,
    );
    expect(evaluateTransition(discarded, 'backlog', OPUS, { reason: 'reopen' }).allowed).toBe(true);
    expect(evaluateTransition(discarded, 'backlog', OPUS).allowed).toBe(false);
    expect(evaluateTransition(discarded, 'backlog', WORKER_OWN, { reason: 'reopen' }).allowed).toBe(
      false,
    );
  });

  it('blocks backlog -> ready until all dependencies are done and exposes getAllowedTransitions', () => {
    const dep = makeTicket('in-progress', { id: 'LW-0001' });
    const target = makeTicket('backlog', { id: 'LW-0002', deps: ['LW-0001'] });
    const byId = new Map<TicketId, TicketFrontmatter>([
      ['LW-0001', dep],
      ['LW-0002', target],
    ]);

    expect(evaluateTransition(target, 'ready', OPUS, { ticketsById: byId }).allowed).toBe(false);

    byId.set('LW-0001', makeTicket('done', { id: 'LW-0001' }));
    expect(evaluateTransition(target, 'ready', OPUS, { ticketsById: byId }).allowed).toBe(true);

    const planningM = makeTicket('planning', { size: 'M' });
    const workerM = getAllowedTransitions(planningM, WORKER_OWN);
    expect(workerM.filter((o) => o.allowed).map((o) => o.to)).toEqual(['in-progress']);

    const planningL = makeTicket('planning', { size: 'L' });
    const workerL = getAllowedTransitions(planningL, WORKER_OWN);
    expect(workerL.filter((o) => o.allowed).map((o) => o.to)).toEqual(['plan-review']);

    const titularL = getAllowedTransitions(planningL, TITULAR);
    expect(titularL.filter((o) => o.allowed).map((o) => o.to)).toEqual([
      'plan-review',
      'ready',
      'discarded',
    ]);
  });
});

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
