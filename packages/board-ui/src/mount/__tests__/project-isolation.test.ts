// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildBacklogConfig, getAllowedTransitions, type TicketFrontmatter } from '@loomwork/core';
import {
  mountBoard,
  type BacklogSnapshot,
  type BoardHost,
  type BoardInstance,
  type TicketCardDto,
} from '../../index.ts';
import { OWNER_ACTOR } from '../../test-support/index.ts';

const CONFIG = buildBacklogConfig({ name: 'proj', prefix: 'LW', areas: ['core'] });
const KEY_A = '/work/alpha/.loomwork';
const KEY_B = '/work/beta/.loomwork';

function card(id: string, title: string): TicketCardDto {
  const fm: TicketFrontmatter = {
    id: id as TicketFrontmatter['id'],
    title,
    type: 'feature',
    phase: 2,
    area: ['core'],
    role: 'builder',
    size: 'M',
    priority: 'alta',
    status: 'backlog',
    deps: [],
    parent: null,
    assignee: null,
    branch: null,
    pr: null,
    github: null,
    created: { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator' },
    history: [
      { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
    ],
  };
  return {
    frontmatter: fm,
    body: '',
    sections: { spec: '', plan: '', log: '', report: '' },
    allowedTransitions: getAllowedTransitions(fm, OWNER_ACTOR, new Map([[fm.id, fm]])),
    depsInfo: [],
    pendingDepsCount: 0,
    liveAgent: null,
    prStatus: null,
    links: { prUrl: null, worktreeWorkspaceId: null, workerTerminalId: null },
    permissions: { edit: true, comment: true, approve: true, reject: true },
  };
}

function snapshot(key: string, title: string, active = true): BacklogSnapshot {
  return {
    status: 'ready',
    projectKey: key,
    active,
    backlogDir: key,
    mainWorktreeDir: key.replace('/.loomwork', ''),
    source: 'workspace',
    language: 'en',
    actor: OWNER_ACTOR,
    config: CONFIG,
    tickets: [card('LW-0001', title)],
    checkIssuesCount: 0,
    updatedAt: '2026-12-07T12:00:00.000Z',
  } as BacklogSnapshot;
}

function withoutLoomwork(overrides: Record<string, unknown> = {}): BacklogSnapshot {
  return {
    status: 'not-initialized',
    projectKey: null,
    active: true,
    project: { key: null, name: 'Acme Shop', path: '/work/acme' },
    otherBoards: [
      { key: KEY_A, name: 'alpha', path: '/work/alpha' },
      { key: KEY_B, name: 'beta', path: '/work/beta' },
    ],
    backlogDir: null,
    mainWorktreeDir: null,
    source: 'none',
    language: 'en',
    actor: OWNER_ACTOR,
    config: null,
    tickets: [],
    checkIssuesCount: 0,
    updatedAt: '2026-12-07T12:00:00.000Z',
    ...overrides,
  } as unknown as BacklogSnapshot;
}

type Handler = (payload: unknown) => void;

function createHarness(options: {
  mode: 'sidebar' | 'editor';
  onRequest: (method: string, payload: unknown) => unknown;
  resolveProjectKey?: () => Promise<string | null>;
  actions?: Partial<BoardHost['actions']>;
}) {
  const requests: Array<{ method: string; payload: unknown }> = [];
  const handlers = new Map<string, Handler[]>();
  const host = {
    mode: options.mode,
    resolveProjectKey: options.resolveProjectKey,
    transport: {
      request: async (method: string, payload?: unknown) => {
        requests.push({ method, payload });
        return options.onRequest(method, payload);
      },
      subscribe: (event: string, handler: Handler) => {
        handlers.set(event, [...(handlers.get(event) ?? []), handler]);
        return () => undefined;
      },
    },
    actions: { openExternal: vi.fn(), ...options.actions },
  } as unknown as BoardHost;
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  root.getBoundingClientRect = () => ({ width: 1100, height: 800 }) as DOMRect;
  const instance = mountBoard(root, host);
  return {
    root,
    requests,
    instance,
    emit: (event: string, payload: unknown) => {
      for (const handler of handlers.get(event) ?? []) handler(payload);
    },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 15));

let active: BoardInstance | null = null;
afterEach(() => {
  active?.unmount();
  active = null;
  document.body.innerHTML = '';
});

describe('LW-0056 surfaces never show or change another project', () => {
  it('AC3: a large view bound to A ignores updates of B and still refreshes with A', async () => {
    const h = createHarness({
      mode: 'editor',
      resolveProjectKey: async () => KEY_A,
      onRequest: (method, payload) => {
        if (method === 'backlog.snapshot') {
          expect((payload as { projectKey?: string }).projectKey).toBe(KEY_A);
          return snapshot(KEY_A, 'Alpha ticket', false);
        }
        return {};
      },
    });
    active = h.instance;
    await flush();
    expect(h.root.textContent).toContain('Alpha ticket');

    h.emit('backlog.updated', snapshot(KEY_B, 'Beta ticket', true));
    await flush();
    expect(h.root.textContent).toContain('Alpha ticket');
    expect(h.root.textContent).not.toContain('Beta ticket');

    h.emit('backlog.updated', snapshot(KEY_A, 'Alpha changed', false));
    await flush();
    expect(h.root.textContent).toContain('Alpha changed');
  });

  it('AC3: a large view ignores PR, UI state and selection events of another project', async () => {
    const h = createHarness({
      mode: 'editor',
      resolveProjectKey: async () => KEY_A,
      onRequest: (method) => (method === 'backlog.snapshot' ? snapshot(KEY_A, 'Alpha', false) : {}),
    });
    active = h.instance;
    await flush();

    h.emit('backlog.ticketSelected', {
      ticketId: 'LW-0001',
      fromSurface: 'panel',
      projectKey: KEY_B,
    });
    h.emit('backlog.prUpdated', { projectKey: KEY_B, prStates: {} });
    await flush();
    expect(h.root.querySelector('.drawer, .detail-drawer, [data-drawer]')).toBeNull();
    expect(
      h.root.querySelector('.kanban-card.is-selected, .kanban-card[aria-selected="true"]'),
    ).toBeNull();
  });

  it('a bound surface sends its own key on every request, and a missing key shows no board', async () => {
    const h = createHarness({
      mode: 'editor',
      resolveProjectKey: async () => null,
      onRequest: () => snapshot(KEY_B, 'Beta ticket'),
    });
    active = h.instance;
    await flush();
    expect(h.root.textContent).not.toContain('Beta ticket');
    expect(h.requests.filter((r) => r.method === 'backlog.snapshot')).toHaveLength(0);
  });

  it('a mutation from a surface rendered for A carries the key of A, even after focus moved', async () => {
    const h = createHarness({
      mode: 'sidebar',
      onRequest: (method) => {
        if (method === 'backlog.snapshot') return snapshot(KEY_A, 'Alpha ticket');
        if (method === 'backlog.move')
          return { ok: true, snapshot: snapshot(KEY_A, 'Alpha ticket') };
        return {};
      },
    });
    active = h.instance;
    await flush();
    const cardEl = h.root.querySelector('.kanban-card[data-ticket-id="LW-0001"]')!;
    const readyCol = h.root.querySelector('[data-status-col="ready"]')!;
    cardEl.dispatchEvent(new Event('dragstart', { bubbles: true }));
    readyCol.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    await flush();
    const move = h.requests.find((r) => r.method === 'backlog.move');
    expect((move?.payload as { projectKey?: string }).projectKey).toBe(KEY_A);
    const ui = h.requests.filter((r) => r.method === 'backlog.getUiState');
    expect((ui[0]?.payload as { projectKey?: string } | undefined)?.projectKey).toBe(KEY_A);
  });

  it('the sidebar follows the active project and drops modal and selection when it changes', async () => {
    const h = createHarness({
      mode: 'sidebar',
      onRequest: (method) => (method === 'backlog.snapshot' ? snapshot(KEY_A, 'Alpha ticket') : {}),
    });
    active = h.instance;
    await flush();
    h.root.querySelector<HTMLElement>('#btn-new-ticket')!.click();
    await flush();
    expect(h.root.querySelector('.modal-backdrop, .modal, [role="dialog"]')).not.toBeNull();

    h.emit('backlog.updated', snapshot(KEY_A, 'Alpha ticket', false));
    h.emit('backlog.updated', snapshot(KEY_B, 'Beta from background', false));
    await flush();
    expect(h.root.textContent).not.toContain('Beta from background');
    expect(h.root.querySelector('.modal-backdrop, .modal, [role="dialog"]')).not.toBeNull();

    h.emit('backlog.updated', snapshot(KEY_B, 'Beta ticket', true));
    await flush();
    expect(h.root.textContent).toContain('Beta ticket');
    expect(h.root.textContent).not.toContain('Alpha ticket');
    expect(h.root.querySelector('.modal-backdrop, .modal, [role="dialog"]')).toBeNull();
  });
});

describe('LW-0056 late answers never move a sidebar back', () => {
  it('drops a late refresh reply of a project that is no longer the active one', async () => {
    let answerRefresh: (value: BacklogSnapshot) => void = () => undefined;
    const h = createHarness({
      mode: 'sidebar',
      onRequest: (method) => {
        if (method === 'backlog.snapshot') return snapshot(KEY_A, 'Alpha ticket');
        if (method === 'backlog.refresh') {
          return new Promise<BacklogSnapshot>((resolve) => {
            answerRefresh = resolve;
          });
        }
        return {};
      },
    });
    active = h.instance;
    await flush();
    h.root.querySelector<HTMLElement>('#btn-refresh')!.click();
    await flush();

    h.emit('backlog.updated', snapshot(KEY_B, 'Beta ticket', true));
    await flush();
    expect(h.root.textContent).toContain('Beta ticket');

    answerRefresh(snapshot(KEY_A, 'Alpha late', false));
    await flush();
    expect(h.root.textContent).toContain('Beta ticket');
    expect(h.root.textContent).not.toContain('Alpha late');
  });

  it('still takes a reply that is marked active', async () => {
    const h = createHarness({
      mode: 'sidebar',
      onRequest: (method) => {
        if (method === 'backlog.snapshot') return snapshot(KEY_A, 'Alpha ticket');
        if (method === 'backlog.refresh') return snapshot(KEY_B, 'Beta now', true);
        return {};
      },
    });
    active = h.instance;
    await flush();
    h.root.querySelector<HTMLElement>('#btn-refresh')!.click();
    await flush();
    expect(h.root.textContent).toContain('Beta now');
  });
});

describe('LW-0056 AC5: screen for a project without Loomwork', () => {
  it('names the project, offers the set-up command and the other boards, and writes nothing', async () => {
    const openProjectBoard = vi.fn();
    const h = createHarness({
      mode: 'sidebar',
      actions: { openProjectBoard },
      onRequest: (method) => (method === 'backlog.snapshot' ? withoutLoomwork() : {}),
    });
    active = h.instance;
    await flush();

    expect(h.root.textContent).toContain('Acme Shop');
    expect(h.root.textContent).toContain('npx loomwork init');
    expect(h.root.querySelector('#btn-copy-init')).not.toBeNull();
    expect(h.root.querySelector('#btn-new-ticket')).toBeNull();
    expect(h.root.querySelector('form, input, textarea, select')).toBeNull();
    expect(h.root.querySelector('.kanban-card')).toBeNull();

    const items = [...h.root.querySelectorAll<HTMLElement>('[data-open-board-key]')];
    expect(items.map((el) => el.dataset.openBoardKey)).toEqual([KEY_A, KEY_B]);
    items[1]!.click();
    expect(openProjectBoard).toHaveBeenCalledWith(KEY_B);
    expect(
      h.requests.some(
        (r) =>
          r.method.startsWith('backlog.') &&
          r.method !== 'backlog.snapshot' &&
          r.method !== 'backlog.getUiState',
      ),
    ).toBe(false);
  });

  it('is written in Spanish when the host locale is Spanish', async () => {
    const h = createHarness({
      mode: 'sidebar',
      onRequest: (method) =>
        method === 'backlog.snapshot' ? withoutLoomwork({ language: 'es' }) : {},
    });
    active = h.instance;
    await flush();
    expect(h.root.textContent).toContain('Acme Shop');
    expect(h.root.textContent).toMatch(/no usa Loomwork/i);
  });

  it('without other boards it shows the project and the command only', async () => {
    const h = createHarness({
      mode: 'sidebar',
      onRequest: (method) =>
        method === 'backlog.snapshot' ? withoutLoomwork({ otherBoards: [] }) : {},
    });
    active = h.instance;
    await flush();
    expect(h.root.querySelector('[data-open-board-key]')).toBeNull();
    expect(h.root.textContent).toContain('npx loomwork init');
  });
});
