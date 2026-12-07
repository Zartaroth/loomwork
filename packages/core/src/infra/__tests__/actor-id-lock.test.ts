import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogError } from '../../domain/errors.ts';
import type { TicketFrontmatter } from '../../domain/types.ts';
import {
  OrcaActorResolver,
  parseWorkerShowResponse,
  type OrcaCliPort,
  type OrcaWorkerDetail,
  type OrcaWorkerSummary,
} from '../actor.ts';
import { allocateNextTicketId } from '../id-allocator.ts';
import { withBacklogLock } from '../lock.ts';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'backlog-unit-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

class FakeOrcaCli implements OrcaCliPort {
  private readonly workers: OrcaWorkerSummary[];
  private readonly details: Map<string, OrcaWorkerDetail>;

  constructor(workers: OrcaWorkerSummary[] = [], details: OrcaWorkerDetail[] = []) {
    this.workers = workers;
    this.details = new Map(details.map((d) => [d.dispatchId, d]));
  }

  isAvailable(): boolean {
    return true;
  }

  async listWorkers(): Promise<OrcaWorkerSummary[]> {
    return this.workers;
  }

  async showWorker(dispatchId: string): Promise<OrcaWorkerDetail | null> {
    return this.details.get(dispatchId) ?? null;
  }
}

function makeTicketStub(
  id: `FIV-${string}`,
  session: string | null,
  dispatch: string | null,
): TicketFrontmatter {
  return {
    id,
    title: 'Stub',
    type: 'feature',
    phase: 1,
    area: ['tools'],
    role: 'builder',
    size: 'M',
    priority: 'media',
    status: 'in-progress',
    deps: [],
    parent: null,
    assignee: session || dispatch ? { dispatch, session } : null,
    branch: null,
    pr: null,
    github: null,
    created: { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator' },
    history: [
      { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
    ],
  };
}

describe('Asignación de identificadores y bloqueo concurrente', () => {
  it('asigna identificadores secuenciales FIV-0001, FIV-0002… dentro del bloqueo', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(path.join(dir, 'next-id'), '1\n', 'utf8');

    const ids = await Promise.all([
      withBacklogLock(dir, () => allocateNextTicketId(dir, 'FIV')),
      withBacklogLock(dir, () => allocateNextTicketId(dir, 'FIV')),
      withBacklogLock(dir, () => allocateNextTicketId(dir, 'FIV')),
    ]);

    expect(ids.sort()).toEqual(['FIV-0001', 'FIV-0002', 'FIV-0003']);
    const nextContent = await fs.readFile(path.join(dir, 'next-id'), 'utf8');
    expect(nextContent.trim()).toBe('4');
  });

  it('serializa dos escrituras concurrentes sin pérdida de actualizaciones', async () => {
    const dir = await makeTempDir();
    const counterPath = path.join(dir, 'counter.txt');
    await fs.writeFile(counterPath, '0', 'utf8');

    const increment = () =>
      withBacklogLock(dir, async () => {
        const current = Number(await fs.readFile(counterPath, 'utf8'));
        await new Promise((resolve) => setTimeout(resolve, 20));
        await fs.writeFile(counterPath, String(current + 1), 'utf8');
      });

    await Promise.all([increment(), increment(), increment()]);
    expect(await fs.readFile(counterPath, 'utf8')).toBe('3');
  });

  it('recupera bloqueos huérfanos caducados y falla con LOCK_TIMEOUT si el bloqueo sigue vigente', async () => {
    const dir = await makeTempDir();
    const lockPath = path.join(dir, '.lock');
    await fs.writeFile(
      lockPath,
      JSON.stringify({
        token: 'orphan',
        pid: 999999,
        owner: 'dead',
        acquiredAt: '2026-12-03T00:00:00.000Z',
        expiresAt: Date.now() - 1000,
      }),
      'utf8',
    );

    const recovered = await withBacklogLock(dir, async () => 'ok', { staleMs: 5000 });
    expect(recovered).toBe('ok');

    // Bloqueo vivo no caducado -> timeout
    await fs.writeFile(
      lockPath,
      JSON.stringify({
        token: 'live',
        pid: process.pid,
        owner: 'other',
        acquiredAt: new Date().toISOString(),
        expiresAt: Date.now() + 60_000,
      }),
      'utf8',
    );

    await expect(
      withBacklogLock(dir, async () => 'never', {
        timeoutMs: 80,
        retryDelayMs: 15,
        staleMs: 60_000,
      }),
    ).rejects.toThrowError(BacklogError);
  });
});

describe('Resolución del actor Orca (OrcaActorResolver)', () => {
  it('deduce owner cuando no hay variables de sesión Orca ni worktree enlazado', async () => {
    const resolver = new OrcaActorResolver({ env: {}, orca: new FakeOrcaCli() });
    const actor = await resolver.resolveActor([]);
    expect(actor.role).toBe('owner');
    expect(actor.actor).toBe('owner');
    expect(actor.rule).toBe('main-checkout');
  });

  it('deduce worker por coincidencia con ORCA_TERMINAL_HANDLE en worker-list', async () => {
    const orca = new FakeOrcaCli([
      {
        dispatchId: 'ctx_abc',
        taskId: 'task_1',
        state: 'ready',
        liveness: 'live',
        agent: 'claude/claude-sonnet-5-5',
        terminal: 'structworker_sonnet',
      },
    ]);
    const resolver = new OrcaActorResolver({
      env: {
        ORCA_AGENT_SESSION_ID: 'sess-s1',
        ORCA_TERMINAL_HANDLE: 'structworker_sonnet',
      },
      orca,
    });
    const actor = await resolver.resolveActor([]);
    expect(actor.role).toBe('worker');
    expect(actor.tier).toBe('solver');
    expect(actor.actor).toBe('worker:solver');
    expect(actor.dispatchId).toBe('ctx_abc');
    expect(actor.rule).toBe('orca-worker');
  });

  it('deduce worker por assignee.session o worker-show cuando falta ORCA_TERMINAL_HANDLE', async () => {
    const orca = new FakeOrcaCli(
      [
        {
          dispatchId: 'ctx_agy',
          taskId: 'task_2',
          state: 'ready',
          liveness: 'live',
          agent: 'antigravity/gemini-4-hydrogen',
        },
      ],
      [
        {
          dispatchId: 'ctx_agy',
          sessionId: 'sess-agy-1',
          terminalHandle: 'structworker_agy',
          worktree: '/tmp/wt-agy',
          agent: 'antigravity',
          model: 'gemini-4-hydrogen',
        },
      ],
    );
    const resolver = new OrcaActorResolver({
      env: { ORCA_AGENT_SESSION_ID: 'sess-agy-1' },
      orca,
    });
    const actor = await resolver.resolveActor([
      makeTicketStub('FIV-0001', 'sess-agy-1', 'ctx_agy'),
    ]);
    expect(actor.role).toBe('worker');
    expect(actor.tier).toBe('builder');
    expect(actor.actor).toBe('worker:builder');
    expect(actor.dispatchId).toBe('ctx_agy');
    expect(actor.ownedTicketId).toBe('FIV-0001');
  });

  it('deduce orchestrator cuando ORCA_AGENT_SESSION_ID está activo pero no es un worker', async () => {
    const resolver = new OrcaActorResolver({
      env: { ORCA_AGENT_SESSION_ID: 'sess-coordinator' },
      orca: new FakeOrcaCli([]),
    });
    const actor = await resolver.resolveActor([makeTicketStub('FIV-0001', 'sess-other', 'ctx_1')]);
    expect(actor.role).toBe('orchestrator');
    expect(actor.actor).toBe('orchestrator');
    expect(actor.rule).toBe('orca-session');
  });

  it('deduce owner cuando solo hay un ORCA_TERMINAL_HANDLE de terminal normal sin ORCA_AGENT_SESSION_ID', async () => {
    const resolver = new OrcaActorResolver({
      env: { ORCA_TERMINAL_HANDLE: 'term_titular_123' },
      orca: new FakeOrcaCli([]),
    });
    const actor = await resolver.resolveActor([]);
    expect(actor.role).toBe('owner');
    expect(actor.actor).toBe('owner');
    expect(actor.terminalHandle).toBe('term_titular_123');
    expect(actor.rule).toBe('main-checkout');
  });

  it('deduce worker cuando solo hay un ORCA_TERMINAL_HANDLE structworker_ sin ORCA_AGENT_SESSION_ID', async () => {
    const resolver = new OrcaActorResolver({
      env: { ORCA_TERMINAL_HANDLE: 'structworker_standalone' },
      orca: new FakeOrcaCli([]),
    });
    const actor = await resolver.resolveActor([]);
    expect(actor.role).toBe('worker');
    expect(actor.actor).toBe('worker:builder');
    expect(actor.rule).toBe('orca-worker');
  });

  it('consulta showWorker(dispatchId) cuando matchedWorker.agent no incluye el modelo', async () => {
    const orca = new FakeOrcaCli(
      [
        {
          dispatchId: 'ctx_sonnet',
          taskId: 'task_s',
          state: 'ready',
          liveness: 'live',
          agent: 'claude',
          terminal: 'structworker_s',
        },
        {
          dispatchId: 'ctx_haiku',
          taskId: 'task_h',
          state: 'succeeded',
          liveness: 'exited',
          terminal: 'structworker_h',
        },
      ],
      [
        {
          dispatchId: 'ctx_sonnet',
          sessionId: 'sess-s',
          terminalHandle: 'structworker_s',
          worktree: null,
          agent: 'claude',
          model: 'claude-sonnet-5-5',
        },
        {
          dispatchId: 'ctx_haiku',
          sessionId: 'sess-h',
          terminalHandle: 'structworker_h',
          worktree: null,
          agent: 'claude',
          model: 'claude-haiku-5-5',
        },
      ],
    );

    const sonnetActor = await new OrcaActorResolver({
      env: { ORCA_TERMINAL_HANDLE: 'structworker_s' },
      orca,
    }).resolveActor([]);
    expect(sonnetActor.role).toBe('worker');
    expect(sonnetActor.actor).toBe('worker:solver');

    const haikuActor = await new OrcaActorResolver({
      env: { ORCA_TERMINAL_HANDLE: 'structworker_h' },
      orca,
    }).resolveActor([]);
    expect(haikuActor.role).toBe('worker');
    expect(haikuActor.actor).toBe('worker:runner');
  });

  it('parsea la respuesta real de worker-show --full incluyendo worktree', () => {
    const parsed = parseWorkerShowResponse(
      {
        ok: true,
        result: {
          dispatch: {
            id: 'ctx_6bb3c3885086',
            processIncarnation: 'structured:70f89e3f-2bed-42b3-8e30-0e82b20a4686',
          },
          worker: {
            worktreeId: '1e9246ab-f661-4ca4-af25::/tmp/loomwork/wt-1',
            effects: [
              {
                kind: 'terminal',
                role: 'agent',
                id: 'structworker_6f6854aa',
                sessionId: '70f89e3f-2bed-42b3-8e30-0e82b20a4686',
              },
            ],
          },
          projection: {
            provider: { id: 'antigravity', model: 'gemini-4-hydrogen' },
          },
        },
      },
      'ctx_6bb3c3885086',
    );
    expect(parsed).toEqual({
      dispatchId: 'ctx_6bb3c3885086',
      sessionId: '70f89e3f-2bed-42b3-8e30-0e82b20a4686',
      terminalHandle: 'structworker_6f6854aa',
      worktree: '/tmp/loomwork/wt-1',
      agent: 'antigravity',
      model: 'gemini-4-hydrogen',
    });
  });
});
