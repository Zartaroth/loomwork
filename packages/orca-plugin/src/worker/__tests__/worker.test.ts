import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService } from '../../../vendor/backlog-core.mjs';
import type { BacklogSnapshot } from '../../protocol.ts';
import type { JsonValue, OrcaWorkerApi } from '../../types/orca-api.ts';
import activate, { deactivate, type WorkerMutationResponse } from '../../worker.ts';

const execFileAsync = promisify(execFile);

const tempDirs: string[] = [];

async function createTempBacklogRepo(): Promise<{ repoDir: string; backlogDir: string }> {
  const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'orca-backlog-worker-'));
  tempDirs.push(repoDir);

  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
  await execFileAsync('git', ['config', 'user.email', 'test@fivold.local'], { cwd: repoDir });
  await fs.writeFile(path.join(repoDir, 'README.md'), '# test\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: repoDir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir });

  const service = new BacklogService({
    cwd: repoDir,
    disablePush: true,
    actorOverride: {
      role: 'titular',
      actor: 'titular',
      sessionId: null,
      dispatchId: null,
      terminalHandle: null,
      orcaAgent: null,
      reason: 'Setup test',
    },
  });
  const initRes = await service.init();
  return { repoDir, backlogDir: initRes.backlogDir };
}

function createMockOrcaWorker(repoDir: string, backlogPath = '') {
  const handlers = new Map<string, (input: unknown, ctx: unknown) => Promise<unknown>>();
  const posts: Array<{ event: string; payload: unknown }> = [];
  const storageMap = new Map<string, JsonValue>();
  const settingsMap = new Map<string, JsonValue>([['backlogPath', backlogPath]]);

  const orca: OrcaWorkerApi = {
    api: { major: 1, minor: 10 },
    events: {
      on: () => ({ dispose: () => {} }),
    },
    host: {
      has: (m: string) =>
        m === 'workspace.readContext' ||
        m === 'workspace.list' ||
        m === 'agents.list' ||
        m === 'workspace.open' ||
        m === 'terminal.focus',
      call: async (method: string) => {
        if (method === 'workspace.readContext') {
          return { workspaceId: 'ws_1', branch: 'develop', displayName: 'develop', terminals: [] };
        }
        if (method === 'workspace.list') {
          return {
            workspaces: [
              {
                id: 'ws_1',
                kind: 'worktree',
                name: 'repo',
                path: repoDir,
                branch: 'refs/heads/develop',
                hostId: 'local',
              },
            ],
            truncated: false,
          };
        }
        if (method === 'agents.list') {
          return { agents: [] };
        }
        return {};
      },
    } as unknown as OrcaWorkerApi['host'],
    panels: {
      handle: (name, fn) => {
        handlers.set(name, fn as (input: unknown, ctx: unknown) => Promise<unknown>);
        return { dispose: () => handlers.delete(name) };
      },
      post: (event, payload) => {
        posts.push({ event, payload });
      },
    },
    storage: {
      get: async (k) => storageMap.get(k) ?? null,
      set: async (k, v) => {
        storageMap.set(k, v);
      },
      delete: async (k) => {
        storageMap.delete(k);
      },
      keys: async () => [...storageMap.keys()],
      onDidChange: () => ({ dispose: () => {} }),
    },
    settings: {
      get: (async (key?: string) =>
        key ? settingsMap.get(key) : Object.fromEntries(settingsMap.entries())) as OrcaWorkerApi['settings']['get'],
      set: async (k, v) => {
        settingsMap.set(k, v);
      },
      onDidChange: () => ({ dispose: () => {} }),
    },
    grantedCapabilities: ['workspace:read', 'workspace:write', 'agent:read', 'settings:own', 'storage:own'],
    log: () => {},
  };

  return {
    orca,
    posts,
    request: async <T>(name: string, input?: unknown): Promise<T> => {
      const fn = handlers.get(name);
      if (!fn) {
        throw new Error(`Missing handler ${name}`);
      }
      return (await fn(input, {
        panel: { id: 'p1', surface: 'panel', contributionId: 'kanban' },
        signal: new AbortController().signal,
      })) as T;
    },
  };
}

afterEach(async () => {
  deactivate();
  delete process.env.ORCA_AGENT_SESSION_ID;
  delete process.env.ORCA_TERMINAL_HANDLE;
  delete process.env.BACKLOG_DISABLE_PUSH;
  delete process.env.BACKLOG_DISABLE_SYNC;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe('worker activation and handlers', () => {
  it('opera como titular aunque el proceso herede variables de worker y ejecuta ciclo completo', async () => {
    process.env.ORCA_AGENT_SESSION_ID = 'inherited-worker-session';
    process.env.ORCA_TERMINAL_HANDLE = 'structworker_inherited';
    process.env.BACKLOG_DISABLE_PUSH = '1';
    process.env.BACKLOG_DISABLE_SYNC = '1';

    const { repoDir } = await createTempBacklogRepo();
    const mock = createMockOrcaWorker(repoDir);
    await activate(mock.orca);

    const initial = await mock.request<BacklogSnapshot>('backlog.snapshot');
    expect(initial.status).toBe('ready');
    expect(initial.actor.role).toBe('titular');
    expect(initial.actor.actor).toBe('titular');
    expect(initial.tickets).toHaveLength(0);

    const created1 = await mock.request<WorkerMutationResponse>('backlog.create', {
      title: 'Ticket padre',
      type: 'feature',
      phase: 0,
      area: ['api'],
      agent: 'agy',
      size: 'M',
      priority: 'alta',
      deps: [],
      branch: null,
      body: '## Objetivo\nBase\n',
    });
    expect(created1.ok).toBe(true);
    expect(created1.snapshot?.tickets).toHaveLength(1);

    const created2 = await mock.request<WorkerMutationResponse>('backlog.create', {
      title: 'Ticket dependiente',
      type: 'feature',
      phase: 0,
      area: ['panel'],
      agent: 'sonnet',
      size: 'S',
      priority: 'media',
      deps: ['FIV-0001'],
      branch: null,
      body: '## Objetivo\nDepende de FIV-0001\n',
    });
    expect(created2.ok).toBe(true);

    const rejected = await mock.request<WorkerMutationResponse>('backlog.move', {
      id: 'FIV-0002',
      to: 'listo',
    });
    expect(rejected.ok).toBe(false);
    expect(rejected.errorCode).toBe('DEPENDENCY_NOT_MET');
    expect(rejected.errorMessage).toContain('FIV-0001');

    const commented = await mock.request<WorkerMutationResponse>('backlog.comment', {
      id: 'FIV-0001',
      text: 'Comentario desde el panel del titular',
    });
    expect(commented.ok).toBe(true);
    const fiv1 = commented.snapshot?.tickets.find((t) => t.frontmatter.id === 'FIV-0001');
    expect(fiv1?.frontmatter.comments[0]?.by).toBe('titular');
  });
});
