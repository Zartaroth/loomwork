import { describe, expect, it } from 'vitest';
import {
  canActorPerformAction,
  evaluateTransition,
  getAllowedTransitions,
} from '../permissions.ts';
import type { ActorContext, TicketFrontmatter, TicketId, TicketStatus } from '../types.ts';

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
    id: 'FIV-0010',
    title: 'Ticket de prueba',
    type: 'feature',
    phase: 1,
    area: ['api'],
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
    comments: [],
    ...overrides,
  };
}

describe('Matriz de roles (§4.2) y máquina de estados (§3)', () => {
  it('cubre todas las celdas de acciones sin transición (create, propose, edit, assign, comment)', () => {
    const ownedTicket = makeTicket('en-curso');

    // create
    expect(canActorPerformAction('create', TITULAR).allowed).toBe(true);
    expect(canActorPerformAction('create', OPUS).allowed).toBe(true);
    expect(canActorPerformAction('create', WORKER_OWN).allowed).toBe(false);

    // propose (worker solo sobre su propio ticket)
    expect(canActorPerformAction('propose', TITULAR, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('propose', OPUS, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('propose', WORKER_OWN, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('propose', WORKER_OTHER, ownedTicket).allowed).toBe(false);

    // edit
    expect(canActorPerformAction('edit', TITULAR, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('edit', OPUS, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('edit', WORKER_OWN, ownedTicket).allowed).toBe(false);

    // assign
    expect(canActorPerformAction('assign', TITULAR, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('assign', OPUS, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('assign', WORKER_OWN, ownedTicket).allowed).toBe(false);

    // comment
    expect(canActorPerformAction('comment', TITULAR, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('comment', OPUS, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('comment', WORKER_OWN, ownedTicket).allowed).toBe(true);
    expect(canActorPerformAction('comment', WORKER_OTHER, ownedTicket).allowed).toBe(false);
  });

  it('cubre aprobar y rechazar una propuesta (propuesta → backlog / descartado)', () => {
    const propuesta = makeTicket('propuesta');
    expect(evaluateTransition(propuesta, 'backlog', TITULAR).allowed).toBe(true);
    expect(evaluateTransition(propuesta, 'backlog', OPUS).allowed).toBe(true);
    expect(evaluateTransition(propuesta, 'backlog', WORKER_OWN).allowed).toBe(false);

    expect(
      evaluateTransition(propuesta, 'descartado', TITULAR, { reason: 'duplicado' }).allowed,
    ).toBe(true);
    expect(
      evaluateTransition(propuesta, 'descartado', OPUS, { reason: 'fuera de alcance' }).allowed,
    ).toBe(true);
    expect(evaluateTransition(propuesta, 'descartado', OPUS).allowed).toBe(false); // falta motivo
    expect(evaluateTransition(propuesta, 'descartado', WORKER_OWN, { reason: 'x' }).allowed).toBe(
      false,
    );
  });

  it('cubre start, block, unblock y review para titular, opus, worker propio y worker ajeno', () => {
    const listo = makeTicket('listo');
    expect(evaluateTransition(listo, 'en-curso', TITULAR).allowed).toBe(true);
    expect(evaluateTransition(listo, 'en-curso', OPUS).allowed).toBe(true);
    expect(evaluateTransition(listo, 'en-curso', WORKER_OWN).allowed).toBe(true);
    expect(evaluateTransition(listo, 'en-curso', WORKER_OTHER).allowed).toBe(false);

    const enCurso = makeTicket('en-curso');
    expect(evaluateTransition(enCurso, 'bloqueado', TITULAR, { reason: 'espera' }).allowed).toBe(
      true,
    );
    expect(evaluateTransition(enCurso, 'bloqueado', OPUS, { reason: 'espera' }).allowed).toBe(true);
    expect(evaluateTransition(enCurso, 'bloqueado', WORKER_OWN, { reason: 'espera' }).allowed).toBe(
      true,
    );
    expect(evaluateTransition(enCurso, 'bloqueado', WORKER_OWN).allowed).toBe(false);
    expect(
      evaluateTransition(enCurso, 'bloqueado', WORKER_OTHER, { reason: 'espera' }).allowed,
    ).toBe(false);

    const bloqueado = makeTicket('bloqueado');
    expect(evaluateTransition(bloqueado, 'en-curso', TITULAR).allowed).toBe(true);
    expect(evaluateTransition(bloqueado, 'en-curso', OPUS).allowed).toBe(true);
    expect(evaluateTransition(bloqueado, 'en-curso', WORKER_OWN).allowed).toBe(true);
    expect(evaluateTransition(bloqueado, 'en-curso', WORKER_OTHER).allowed).toBe(false);

    expect(evaluateTransition(enCurso, 'en-revision', TITULAR, { pr: 12 }).allowed).toBe(true);
    expect(evaluateTransition(enCurso, 'en-revision', OPUS, { pr: 12 }).allowed).toBe(true);
    expect(evaluateTransition(enCurso, 'en-revision', WORKER_OWN, { pr: 12 }).allowed).toBe(true);
    expect(evaluateTransition(enCurso, 'en-revision', WORKER_OWN).allowed).toBe(false); // sin PR
    expect(evaluateTransition(enCurso, 'en-revision', WORKER_OTHER, { pr: 12 }).allowed).toBe(
      false,
    );
  });

  it('cubre request-changes, desasignación (→ listo), reapertura (descartado → backlog) y descarte', () => {
    const enRevision = makeTicket('en-revision', { pr: 12 });
    expect(evaluateTransition(enRevision, 'en-curso', TITULAR, { reason: 'ajustes' }).allowed).toBe(
      true,
    );
    expect(evaluateTransition(enRevision, 'en-curso', OPUS, { reason: 'ajustes' }).allowed).toBe(
      true,
    );
    expect(evaluateTransition(enRevision, 'en-curso', OPUS).allowed).toBe(false);
    expect(
      evaluateTransition(enRevision, 'en-curso', WORKER_OWN, { reason: 'ajustes' }).allowed,
    ).toBe(false);

    // en-curso -> listo y bloqueado -> listo
    const enCurso = makeTicket('en-curso');
    const bloqueado = makeTicket('bloqueado');
    const unassignTitular = evaluateTransition(enCurso, 'listo', TITULAR, { reason: 'reasignar' });
    expect(unassignTitular.allowed).toBe(true);
    if (unassignTitular.allowed) {
      expect(unassignTitular.spec.clearsAssignee).toBe(true);
    }
    expect(evaluateTransition(enCurso, 'listo', OPUS, { reason: 'reasignar' }).allowed).toBe(true);
    expect(evaluateTransition(enCurso, 'listo', WORKER_OWN, { reason: 'x' }).allowed).toBe(false);
    expect(evaluateTransition(bloqueado, 'listo', OPUS, { reason: 'reasignar' }).allowed).toBe(
      true,
    );
    expect(evaluateTransition(bloqueado, 'listo', WORKER_OWN, { reason: 'x' }).allowed).toBe(false);

    // descartado -> backlog (reabrir)
    const descartado = makeTicket('descartado');
    expect(
      evaluateTransition(descartado, 'backlog', TITULAR, { reason: 'reabierto' }).allowed,
    ).toBe(true);
    expect(evaluateTransition(descartado, 'backlog', OPUS, { reason: 'reabierto' }).allowed).toBe(
      true,
    );
    expect(evaluateTransition(descartado, 'backlog', OPUS).allowed).toBe(false);
    expect(
      evaluateTransition(descartado, 'backlog', WORKER_OWN, { reason: 'reabierto' }).allowed,
    ).toBe(false);

    // -> descartado desde todos los estados activos
    for (const status of ['backlog', 'listo', 'en-curso', 'bloqueado', 'en-revision'] as const) {
      const t = makeTicket(status);
      expect(evaluateTransition(t, 'descartado', TITULAR, { reason: 'no aplica' }).allowed).toBe(
        true,
      );
      expect(evaluateTransition(t, 'descartado', OPUS, { reason: 'no aplica' }).allowed).toBe(true);
      expect(evaluateTransition(t, 'descartado', WORKER_OWN, { reason: 'no aplica' }).allowed).toBe(
        false,
      );
    }
  });

  it('restringe → hecho solo desde en-curso (titular) y en-revision (titular/sistema)', () => {
    const enRevision = makeTicket('en-revision', { pr: 4 });
    expect(evaluateTransition(enRevision, 'hecho', TITULAR).allowed).toBe(true);
    expect(evaluateTransition(enRevision, 'hecho', SISTEMA).allowed).toBe(true);
    expect(evaluateTransition(enRevision, 'hecho', OPUS).allowed).toBe(false);
    expect(evaluateTransition(enRevision, 'hecho', WORKER_OWN).allowed).toBe(false);

    const enCurso = makeTicket('en-curso');
    expect(evaluateTransition(enCurso, 'hecho', TITULAR).allowed).toBe(true);
    expect(evaluateTransition(enCurso, 'hecho', SISTEMA).allowed).toBe(false);
    expect(evaluateTransition(enCurso, 'hecho', OPUS).allowed).toBe(false);
    expect(evaluateTransition(enCurso, 'hecho', WORKER_OWN).allowed).toBe(false);

    for (const invalidFrom of [
      'propuesta',
      'backlog',
      'listo',
      'bloqueado',
      'descartado',
    ] as const) {
      expect(evaluateTransition(makeTicket(invalidFrom), 'hecho', TITULAR).allowed).toBe(false);
    }
  });

  it('impide pasar a listo si alguna dependencia no está en hecho', () => {
    const dep = makeTicket('en-curso', { id: 'FIV-0001' });
    const target = makeTicket('backlog', { id: 'FIV-0002', deps: ['FIV-0001'] });
    const byId = new Map<TicketId, TicketFrontmatter>([
      ['FIV-0001', dep],
      ['FIV-0002', target],
    ]);

    const rejected = evaluateTransition(target, 'listo', OPUS, { ticketsById: byId });
    expect(rejected.allowed).toBe(false);

    byId.set('FIV-0001', makeTicket('hecho', { id: 'FIV-0001' }));
    expect(evaluateTransition(target, 'listo', OPUS, { ticketsById: byId }).allowed).toBe(true);
  });

  it('permite a BK-3 consultar getAllowedTransitions para habilitar o desactivar el arrastre', () => {
    const enRevision = makeTicket('en-revision', { pr: 7 });
    const forWorker = getAllowedTransitions(enRevision, WORKER_OWN);
    expect(forWorker.every((opt) => !opt.allowed && typeof opt.reason === 'string')).toBe(true);

    const forOpus = getAllowedTransitions(enRevision, OPUS);
    const toHecho = forOpus.find((opt) => opt.to === 'hecho');
    const toEnCurso = forOpus.find((opt) => opt.to === 'en-curso');
    expect(toHecho?.allowed).toBe(false);
    expect(toHecho?.reason).toContain('opus');
    expect(toEnCurso?.allowed).toBe(true);
  });
});
