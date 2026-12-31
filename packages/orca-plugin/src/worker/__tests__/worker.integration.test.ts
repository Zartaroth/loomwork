import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BacklogService } from '../../../vendor/backlog-core.mjs';
import type { BacklogSnapshot } from '@loomwork/board-ui';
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
      reason: 'Setup test',
    },
  });
  const initRes = await service.init({
    name: 'fivold-platform',
    prefix: 'FIV',
    areas: ['api', 'panel', 'portal', 'packages', 'e2e', 'docs', 'tools'],
    phases: [
      { id: 0, name: 'Base', description: 'Fase base.' },
      { id: 1, name: 'Comercial', description: 'Fase comercial.' },
    ],
  });
  return { repoDir, backlogDir: initRes.backlogDir };
}

function createMockOrcaWorker(repoDir: string, loomworkPath = '') {
  const handlers = new Map<string, (input: unknown, ctx: unknown) => Promise<unknown>>();
  const commands = new Map<string, (args: unknown, ctx: { signal: AbortSignal }) => unknown>();
  const posts: Array<{ event: string; payload: unknown }> = [];
  const editorOpens: Array<{ workspaceId: string; path: string }> = [];
  const storageMap = new Map<string, JsonValue>();
  const settingsMap = new Map<string, JsonValue>([['loomworkPath', loomworkPath]]);

  const orca: OrcaWorkerApi = {
    api: { major: 1, minor: 10 },
    commands: {
      register: (id, fn) => {
        commands.set(id, fn);
        return { dispose: () => commands.delete(id) };
      },
    },
    events: {
      on: () => ({ dispose: () => {} }),
    },
    host: {
      has: (m: string) =>
        m === 'workspace.readContext' ||
        m === 'workspace.list' ||
        m === 'agents.list' ||
        m === 'workspace.open' ||
        m === 'editor.open' ||
        m === 'terminal.focus',
      call: async (method: string, params?: unknown) => {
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
        if (method === 'editor.open') {
          editorOpens.push(params as { workspaceId: string; path: string });
          return { opened: true };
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
        key
          ? settingsMap.get(key)
          : Object.fromEntries(settingsMap.entries())) as OrcaWorkerApi['settings']['get'],
      set: async (k, v) => {
        settingsMap.set(k, v);
      },
      onDidChange: () => ({ dispose: () => {} }),
    },
    grantedCapabilities: [
      'workspace:read',
      'workspace:write',
      'agent:read',
      'settings:own',
      'storage:own',
    ],
    log: () => {},
  };

  return {
    orca,
    posts,
    editorOpens,
    runCommand: async (id: string) => {
      const fn = commands.get(id);
      if (!fn) {
        throw new Error(`Missing command ${id}`);
      }
      return fn(undefined, { signal: new AbortController().signal });
    },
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

// This file keeps the real `process.env` on purpose: it never spawns the CLI. The worker runs
// in-process and reads the identity variables itself, so the tests must set them on
// `process.env`. Every key a test touches is saved before it and restored in afterEach, so
// nothing leaks to the next test or file.
const TOUCHED_ENV_KEYS = [
  'ORCA_AGENT_SESSION_ID',
  'ORCA_TERMINAL_HANDLE',
  'BACKLOG_DISABLE_PUSH',
  'LOOMWORK_DISABLE_SYNC',
] as const;
const savedEnv = new Map<string, string | undefined>();

beforeEach(() => {
  for (const key of TOUCHED_ENV_KEYS) savedEnv.set(key, process.env[key]);
});

afterEach(async () => {
  deactivate();
  for (const key of TOUCHED_ENV_KEYS) {
    const value = savedEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe('worker activation and handlers', () => {
  it('operates as owner even if the process inherits worker variables, and runs the full cycle', async () => {
    process.env.ORCA_AGENT_SESSION_ID = 'inherited-worker-session';
    process.env.ORCA_TERMINAL_HANDLE = 'structworker_inherited';
    process.env.BACKLOG_DISABLE_PUSH = '1';
    process.env.LOOMWORK_DISABLE_SYNC = '1';

    const { repoDir } = await createTempBacklogRepo();
    const mock = createMockOrcaWorker(repoDir);
    await activate(mock.orca);

    const initial = await mock.request<BacklogSnapshot>('backlog.snapshot');
    expect(initial.status).toBe('ready');
    expect(initial.actor.role).toBe('owner');
    expect(initial.actor.actor).toBe('owner');
    expect(initial.tickets).toHaveLength(0);
    const projectKey = initial.projectKey;
    expect(projectKey).toBeTruthy();
    expect(initial.epics).toEqual([]);

    const epicSvc = new BacklogService({
      cwd: repoDir,
      disablePush: true,
      actorOverride: {
        role: 'orchestrator',
        tier: null,
        actor: 'orchestrator',
        ownedTicketId: null,
        rule: 'override',
        worktree: null,
        sessionId: null,
        dispatchId: null,
        terminalHandle: null,
        orcaAgent: null,
        reason: 'Setup epic test',
      },
    });
    await epicSvc.createEpic({ title: 'Épica de prueba' });
    const afterEpic = await mock.request<BacklogSnapshot>('backlog.refresh');
    expect(afterEpic.epics).toEqual([{ id: 'EPIC-01', title: 'Épica de prueba', status: 'open' }]);

    const created1 = await mock.request<WorkerMutationResponse>('backlog.create', {
      projectKey,
      title: 'Ticket padre',
      type: 'feature',
      phase: 0,
      area: ['api'],
      role: 'builder',
      size: 'M',
      priority: 'alta',
      deps: [],
      branch: null,
      body: '## Objetivo\nBase\n',
    });
    expect(created1.ok).toBe(true);
    expect(created1.snapshot?.tickets).toHaveLength(1);

    const created2 = await mock.request<WorkerMutationResponse>('backlog.create', {
      projectKey,
      title: 'Ticket dependiente',
      type: 'feature',
      phase: 0,
      area: ['panel'],
      role: 'solver',
      size: 'S',
      priority: 'media',
      deps: ['FIV-0001'],
      branch: null,
      body: '### Objective\nDepende de FIV-0001\n\n### Context\nPanel.\n\n### Scope\nPanel.\n\n### Done when\n- [ ] AC1 — Works.\n',
    });
    expect(created2.ok).toBe(true);

    const rejected = await mock.request<WorkerMutationResponse>('backlog.move', {
      projectKey,
      id: 'FIV-0002',
      to: 'ready',
    });
    expect(rejected.ok).toBe(false);
    expect(rejected.errorCode).toBe('DEPENDENCY_NOT_MET');
    expect(rejected.errorMessage).toContain('FIV-0001');

    const commented = await mock.request<WorkerMutationResponse>('backlog.comment', {
      projectKey,
      id: 'FIV-0001',
      text: 'Comentario desde el panel del titular',
    });
    expect(commented.ok).toBe(true);
    const fiv1 = commented.snapshot?.tickets.find((t) => t.frontmatter.id === 'FIV-0001');
    expect(fiv1?.sections.log).toContain('owner · Comentario desde el panel del titular');

    // Opening board in large view creates .loomwork/board.loomwork (gitignored) and calls editor.open
    const boardRes = await mock.request<{ ok: boolean; path?: string }>('backlog.openBoard');
    expect(boardRes.ok).toBe(true);
    expect(existsSync(path.join(repoDir, '.loomwork', 'board.loomwork'))).toBe(true);
    expect(mock.editorOpens).toEqual([{ workspaceId: 'ws_1', path: '.loomwork/board.loomwork' }]);

    const { stdout: backlogGitStatus } = await execFileAsync('git', ['status', '--short'], {
      cwd: path.join(repoDir, '.loomwork'),
    });
    expect(backlogGitStatus.trim()).toBe('');

    // The openBoard palette command also opens the editor
    await mock.runCommand('openBoard');
    expect(mock.editorOpens).toHaveLength(2);

    // Persistence and merge of collapsedListGroups and filters in storage (selection not saved)
    await mock.request('backlog.setUiState', {
      projectKey,
      collapsedListGroups: { done: true },
      filters: { phase: 0, role: 'builder', area: 'all', type: 'all', priority: 'all', search: '' },
    });
    await mock.request('backlog.setUiState', {
      projectKey,
      discardedExpanded: true,
    });
    const savedUiState = await mock.request<{
      collapsedListGroups?: Record<string, boolean>;
      discardedExpanded?: boolean;
      filters?: { role?: string };
      selectedTicketId?: unknown;
    }>('backlog.getUiState', { projectKey });
    expect(savedUiState.collapsedListGroups).toEqual({ done: true });
    expect(savedUiState.discardedExpanded).toBe(true);
    expect(savedUiState.filters?.role).toBe('builder');
    expect(savedUiState.selectedTicketId).toBeUndefined();

    // Selection from the editor without a visible panel -> panelVisible: false, ephemeral (not persisted)
    const noPanelRes = await mock.request<{
      ok: boolean;
      selectedTicketId: string | null;
      panelVisible: boolean;
    }>('backlog.selectTicket', { ticketId: 'FIV-0001', fromSurface: 'editor' });
    expect(noPanelRes).toEqual({ ok: true, selectedTicketId: 'FIV-0001', panelVisible: false });
    const afterSelectUiState = await mock.request<Record<string, unknown>>('backlog.getUiState', {
      projectKey,
    });
    expect(afterSelectUiState.selectedTicketId).toBeUndefined();

    // Selection from the editor with a visible panel answering panelAck -> panelVisible: true
    const ackPromise = mock.request<{
      ok: boolean;
      selectedTicketId: string | null;
      panelVisible: boolean;
    }>('backlog.selectTicket', { ticketId: 'FIV-0002', fromSurface: 'editor' });
    await new Promise((r) => setTimeout(r, 15));
    const lastSelectPost = [...mock.posts]
      .reverse()
      .find((p) => p.event === 'backlog.ticketSelected');
    const probeId = (lastSelectPost?.payload as { probeId?: string } | undefined)?.probeId;
    expect(probeId).toBeTruthy();
    await mock.request('backlog.panelAck', { probeId, visible: true });
    expect(await ackPromise).toEqual({
      ok: true,
      selectedTicketId: 'FIV-0002',
      panelVisible: true,
    });
  });

  it('resolves snapshot.language via resolveStatusLanguage (es-PE -> es, unknown -> en)', async () => {
    process.env.BACKLOG_DISABLE_PUSH = '1';
    process.env.LOOMWORK_DISABLE_SYNC = '1';

    const { repoDir } = await createTempBacklogRepo();
    const svc = new BacklogService({
      cwd: repoDir,
      disablePush: true,
      actorOverride: {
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
        reason: 'Language test',
      },
    });

    await svc.configSet('project.language', 'es-PE');
    const mock = createMockOrcaWorker(repoDir);
    await activate(mock.orca);
    const esSnapshot = await mock.request<BacklogSnapshot>('backlog.snapshot');
    expect(esSnapshot.language).toBe('es');

    await svc.configSet('project.language', 'tlh');
    const unknownSnapshot = await mock.request<BacklogSnapshot>('backlog.refresh');
    expect(unknownSnapshot.language).toBe('en');
  });
});
