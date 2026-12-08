// @vitest-environment jsdom
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildBacklogConfig,
  getAllowedTransitions,
  type ActorContext,
  type TicketFrontmatter,
} from '@loomwork/core';
import {
  mountBoard,
  type BacklogSnapshot,
  type BoardHost,
  type BoardInstance,
  type TicketCardDto,
} from '../../index.ts';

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

const CONFIG = buildBacklogConfig({
  name: 'loomwork',
  prefix: 'LW',
  areas: ['board-ui', 'core'],
});

function makeTicketCard(overrides?: Partial<TicketFrontmatter>): TicketCardDto {
  const fm: TicketFrontmatter = {
    id: 'LW-0101',
    title: 'Shared board UI ticket',
    type: 'feature',
    phase: 2,
    area: ['board-ui'],
    role: 'builder',
    size: 'M',
    priority: 'alta',
    status: 'backlog',
    deps: [],
    parent: null,
    assignee: null,
    branch: 'feature/board-ui',
    pr: 7,
    github: null,
    created: { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator' },
    history: [
      { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
    ],
    ...overrides,
  };

  const byId = new Map([[fm.id, fm]]);
  return {
    frontmatter: fm,
    body: '### Objective\nTest.\n\n### Context\nTest.\n\n### Scope\nTest.\n\n### Done when\n- [ ] AC1\n',
    sections: {
      spec: '### Objective\nTest.\n\n### Context\nTest.\n\n### Scope\nTest.\n\n### Done when\n- [ ] AC1',
      plan: '',
      log: '',
      report: '',
    },
    allowedTransitions: getAllowedTransitions(fm, OWNER_ACTOR, byId),
    depsInfo: [],
    pendingDepsCount: 0,
    liveAgent: null,
    prStatus: null,
    links: {
      prUrl: 'https://github.com/loomwork/loomwork/pull/7',
      worktreeWorkspaceId: 'ws_42',
      workerTerminalId: 'term_99',
    },
    permissions: { edit: true, comment: true, approve: true, reject: true },
  };
}

function makeSnapshot(tickets: TicketCardDto[]): BacklogSnapshot {
  return {
    status: 'ready',
    backlogDir: '/tmp/repo/.loomwork',
    mainWorktreeDir: '/tmp/repo',
    source: 'workspace',
    language: 'en',
    actor: OWNER_ACTOR,
    config: CONFIG,
    tickets,
    checkIssuesCount: 0,
    updatedAt: '2026-12-07T12:00:00.000Z',
  };
}

function createRootWithWidth(width: number): HTMLElement {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  root.getBoundingClientRect = () =>
    ({
      width,
      height: 800,
      top: 0,
      left: 0,
      right: width,
      bottom: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  return root;
}

async function flushAsync(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 10));
}

function stripNonTestComments(source: string, ext: string): string {
  if (ext === '.css') {
    return source.replace(/\/\*[\s\S]*?\*\//g, '');
  }
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');
}

async function collectFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') {
        continue;
      }
      files.push(...(await collectFiles(full)));
    } else {
      files.push(full);
    }
  }
  return files;
}

let activeInstance: BoardInstance | null = null;

afterEach(() => {
  activeInstance?.unmount();
  activeInstance = null;
  document.body.innerHTML = '';
});

describe('LW-0011 acceptance criteria', () => {
  it('AC1: board-ui source contains no Orca or vendor references and plugin entries hold only host wiring', async () => {
    const boardUiSrc = path.resolve(import.meta.dirname, '../..');
    const sourceFiles = await collectFiles(boardUiSrc);
    expect(sourceFiles.length).toBeGreaterThan(0);

    for (const filePath of sourceFiles) {
      const ext = path.extname(filePath);
      const raw = await fs.readFile(filePath, 'utf8');
      const stripped = stripNonTestComments(raw, ext);
      expect(stripped, `Unexpected Orca reference in ${filePath}`).not.toMatch(/orca/i);
      if (ext === '.ts') {
        expect(stripped, `Unexpected vendor import in ${filePath}`).not.toMatch(
          /backlog-core\.d\.mts|vendor\//,
        );
      }
    }

    const pluginSrc = path.resolve(boardUiSrc, '../../orca-plugin/src');
    const panelEntries = (await fs.readdir(path.join(pluginSrc, 'panel'))).sort();
    const editorEntries = (await fs.readdir(path.join(pluginSrc, 'editor'))).sort();
    expect(panelEntries).toEqual(['index.ts', 'main.ts']);
    expect(editorEntries).toEqual(['index.ts', 'main.ts']);
  });

  it('AC2: mounts with fake host transport, renders Kanban and list, and sends backlog.move on card move', async () => {
    const initialSnapshot = makeSnapshot([makeTicketCard({ id: 'LW-0101', status: 'backlog' })]);
    const movedSnapshot = makeSnapshot([makeTicketCard({ id: 'LW-0101', status: 'ready' })]);
    const requestCalls: Array<{ method: string; payload: unknown }> = [];

    const host: BoardHost = {
      mode: 'sidebar',
      transport: {
        request: async <T>(method: string, payload?: unknown): Promise<T> => {
          requestCalls.push({ method, payload });
          if (method === 'backlog.snapshot') {
            return initialSnapshot as T;
          }
          if (method === 'backlog.getUiState') {
            return {} as T;
          }
          if (method === 'backlog.move') {
            return { ok: true, snapshot: movedSnapshot } as T;
          }
          if (method === 'backlog.selectTicket') {
            return { ok: true, selectedTicketId: null, panelVisible: true } as T;
          }
          return {} as T;
        },
        subscribe: () => () => {},
      },
      actions: {
        openExternal: vi.fn(),
      },
    };

    const wideRoot = createRootWithWidth(1024);
    activeInstance = mountBoard(wideRoot, host);
    await flushAsync();

    expect(requestCalls.some((c) => c.method === 'backlog.snapshot')).toBe(true);
    expect(wideRoot.querySelector('.kanban-board')).not.toBeNull();
    expect(wideRoot.querySelector('.compact-list')).toBeNull();
    expect(wideRoot.textContent).toContain('LW-0101');

    const card = wideRoot.querySelector('.kanban-card[data-ticket-id="LW-0101"]');
    const readyCol = wideRoot.querySelector('[data-status-col="ready"]');
    expect(card).not.toBeNull();
    expect(readyCol).not.toBeNull();

    card!.dispatchEvent(new Event('dragstart', { bubbles: true }));
    readyCol!.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    await flushAsync();

    expect(requestCalls).toContainEqual({
      method: 'backlog.move',
      payload: { id: 'LW-0101', to: 'ready' },
    });

    activeInstance.unmount();
    const narrowRoot = createRootWithWidth(420);
    activeInstance = mountBoard(narrowRoot, host);
    await flushAsync();

    expect(narrowRoot.querySelector('.compact-list')).not.toBeNull();
    expect(narrowRoot.querySelector('.kanban-board')).toBeNull();
    expect(narrowRoot.textContent).toContain('LW-0101');
  });

  it('AC3: omits openWorktree and focusWorkerChat buttons when absent and calls host actions when provided', async () => {
    const snapshot = makeSnapshot([makeTicketCard({ id: 'LW-0102', status: 'in-progress' })]);
    const transport: BoardHost['transport'] = {
      request: async <T>(method: string): Promise<T> => {
        if (method === 'backlog.snapshot') {
          return snapshot as T;
        }
        if (method === 'backlog.getUiState') {
          return {} as T;
        }
        if (method === 'backlog.selectTicket') {
          return { ok: true, selectedTicketId: 'LW-0102', panelVisible: true } as T;
        }
        return {} as T;
      },
      subscribe: () => () => {},
    };

    const openExternalOnly = vi.fn();
    const rootWithout = createRootWithWidth(1024);
    activeInstance = mountBoard(rootWithout, {
      mode: 'sidebar',
      transport,
      actions: { openExternal: openExternalOnly },
    });
    await flushAsync();

    rootWithout.querySelector<HTMLElement>('.kanban-card[data-ticket-id="LW-0102"]')!.click();
    await flushAsync();

    expect(rootWithout.querySelector('[data-open-pr]')).not.toBeNull();
    expect(rootWithout.querySelector('[data-open-worktree]')).toBeNull();
    expect(rootWithout.querySelector('[data-focus-chat]')).toBeNull();

    activeInstance.unmount();

    const openExternal = vi.fn();
    const openWorktree = vi.fn();
    const focusWorkerChat = vi.fn();
    const rootWith = createRootWithWidth(1024);
    activeInstance = mountBoard(rootWith, {
      mode: 'sidebar',
      transport,
      actions: { openExternal, openWorktree, focusWorkerChat },
    });
    await flushAsync();

    rootWith.querySelector<HTMLElement>('.kanban-card[data-ticket-id="LW-0102"]')!.click();
    await flushAsync();

    const wtBtn = rootWith.querySelector<HTMLElement>('[data-open-worktree]');
    const chatBtn = rootWith.querySelector<HTMLElement>('[data-focus-chat]');
    const prBtn = rootWith.querySelector<HTMLElement>('[data-open-pr]');
    expect(wtBtn).not.toBeNull();
    expect(chatBtn).not.toBeNull();
    expect(prBtn).not.toBeNull();

    wtBtn!.click();
    chatBtn!.click();
    prBtn!.click();

    expect(openWorktree).toHaveBeenCalledTimes(1);
    expect(openWorktree).toHaveBeenCalledWith('ws_42');
    expect(focusWorkerChat).toHaveBeenCalledTimes(1);
    expect(focusWorkerChat).toHaveBeenCalledWith('term_99');
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(openExternal).toHaveBeenCalledWith('https://github.com/loomwork/loomwork/pull/7');
  });
});
