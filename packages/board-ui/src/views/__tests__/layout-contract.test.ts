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
import { createInitialPanelState } from '../../state/index.ts';
import { OWNER_ACTOR } from '../../test-support/index.ts';
import { renderBoardHtml } from '../board-view.ts';
import { renderDetailDrawerHtml } from '../detail-drawer.ts';
import { renderModalHtml } from '../modals.ts';
import { renderProposalsTrayHtml } from '../proposals-tray.ts';

const CONFIG = buildBacklogConfig({
  name: 'my-very-long-loomwork-project-name',
  prefix: 'LW',
  areas: ['board-ui', 'core'],
  phases: [
    { id: 0, name: 'Foundation', description: 'Phase 0' },
    { id: 1, name: 'Core', description: 'Phase 1' },
    { id: 2, name: 'Board & UI', description: 'Phase 2' },
    { id: 3, name: 'Integrations', description: 'Phase 3' },
    { id: 4, name: 'Release', description: 'Phase 4' },
    { id: 5, name: 'Polish', description: 'Phase 5' },
  ],
});

function makeCard(overrides?: Partial<TicketFrontmatter>): TicketCardDto {
  const fm: TicketFrontmatter = {
    id: 'LW-0201',
    title: 'Sample layout contract ticket',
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
    branch: null,
    pr: null,
    github: null,
    created: { at: '2026-12-10T10:00:00.000Z', by: 'orchestrator' },
    history: [
      { at: '2026-12-10T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
    ],
    ...overrides,
  };
  const byId = new Map([[fm.id, fm]]);
  return {
    frontmatter: fm,
    body: '### Objective\nVerify _italics around `code`_.\n',
    sections: {
      spec: '### Objective\nVerify _italics around `code`_.',
      plan: '- [ ] T1 Step',
      log: '',
      report: '',
    },
    allowedTransitions: getAllowedTransitions(fm, OWNER_ACTOR, byId),
    depsInfo: [],
    pendingDepsCount: 0,
    liveAgent: null,
    prStatus: null,
    links: { prUrl: null, worktreeWorkspaceId: null, workerTerminalId: null },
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
    checkIssuesCount: 1,
    wip: {
      active: 1,
      maxActive: 4,
      maxActivePerActor: 2,
      perActor: [],
      over: [],
    },
    updatedAt: '2026-12-10T12:00:00.000Z',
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
  await new Promise((resolve) => setTimeout(resolve, 25));
}

let activeInstance: BoardInstance | null = null;

afterEach(() => {
  activeInstance?.unmount();
  activeInstance = null;
  document.body.innerHTML = '';
});

describe('LW-0057 layout and interaction contract', () => {
  it('AC1: renders a two-row header in list mode with full project title, open-board and refresh buttons', () => {
    const state = createInitialPanelState({
      surface: 'panel',
      viewportWidth: 320,
      capabilities: { openBoard: true },
    });
    state.loading = false;
    state.snapshot = makeSnapshot([makeCard({ id: 'LW-0201', status: 'backlog' })]);

    const container = document.createElement('div');
    container.innerHTML = renderBoardHtml(state);

    const primaryRow = container.querySelector('.topbar .topbar-row-primary');
    const secondaryRow = container.querySelector('.topbar .topbar-row-secondary');
    expect(primaryRow).not.toBeNull();
    expect(secondaryRow).not.toBeNull();

    const repoBadge = primaryRow!.querySelector<HTMLElement>('.repo-badge');
    expect(repoBadge).not.toBeNull();
    expect(repoBadge!.getAttribute('title')).toContain('my-very-long-loomwork-project-name');

    expect(primaryRow!.querySelector('.brand-title')).not.toBeNull();
    expect(primaryRow!.querySelector('#btn-open-board')).not.toBeNull();
    expect(primaryRow!.querySelector('#btn-refresh')).not.toBeNull();

    expect(secondaryRow!.querySelector('.wip-badge')).not.toBeNull();
    expect(secondaryRow!.querySelector('#btn-proposals')).not.toBeNull();
    expect(secondaryRow!.querySelector('#btn-new-ticket')).not.toBeNull();
  });

  it('AC2: ensures all icon-only buttons have aria-label and collapsible controls have aria-expanded', () => {
    const state = createInitialPanelState({
      surface: 'panel',
      viewportWidth: 1280,
      capabilities: { openBoard: true },
    });
    state.loading = false;
    state.snapshot = makeSnapshot([makeCard({ id: 'LW-0201', status: 'backlog' })]);
    state.selectedTicketId = 'LW-0201';
    state.proposalsOpen = true;
    state.errorBanner = 'Sample error';

    const container = document.createElement('div');
    const modals = [
      { kind: 'create' } as const,
      { kind: 'edit', ticketId: 'LW-0201' } as const,
      {
        kind: 'transition',
        ticketId: 'LW-0201',
        from: 'backlog',
        to: 'discarded',
        requiresReason: true,
        requiresPr: false,
        defaultPr: null,
        defaultBranch: null,
      } as const,
    ];

    for (const modal of modals) {
      state.modal = modal;
      container.innerHTML = [
        renderBoardHtml(state),
        renderDetailDrawerHtml(state),
        renderProposalsTrayHtml(state),
        renderModalHtml(state),
      ].join('');

      for (const iconBtn of container.querySelectorAll(
        'button.btn-icon, button.btn-close-banner',
      )) {
        const label = iconBtn.getAttribute('aria-label')?.trim() ?? '';
        expect(label.length, `Missing aria-label on ${iconBtn.outerHTML}`).toBeGreaterThan(0);
      }
    }

    expect(container.querySelector('.phase-tabs-wrap')).not.toBeNull();
    const collapsedToggle = container.querySelector('[data-status-col="ready"] .collapsed-rail');
    expect(collapsedToggle?.getAttribute('aria-expanded')).toBe('false');
  });

  it('AC3: collapses empty Kanban columns into narrow rails with name and count, persisting explicit clicks', async () => {
    const snapshot = makeSnapshot([
      makeCard({ id: 'LW-0201', status: 'backlog' }),
      makeCard({ id: 'LW-0202', status: 'done' }),
    ]);
    const uiStateWrites: unknown[] = [];

    const host: BoardHost = {
      mode: 'sidebar',
      transport: {
        request: async <T>(method: string, payload?: unknown): Promise<T> => {
          if (method === 'backlog.snapshot') return snapshot as T;
          if (method === 'backlog.getUiState') return {} as T;
          if (method === 'backlog.setUiState') {
            uiStateWrites.push(payload);
            return { ok: true } as T;
          }
          return {} as T;
        },
        subscribe: () => () => {},
      },
      actions: { openExternal: vi.fn() },
    };

    const root = createRootWithWidth(1280);
    activeInstance = mountBoard(root, host);
    await flushAsync();

    expect(
      root.querySelector('[data-status-col="backlog"]')?.classList.contains('is-collapsed'),
    ).toBe(false);
    expect(root.querySelector('[data-status-col="done"]')?.classList.contains('is-collapsed')).toBe(
      false,
    );

    const emptyStatuses = [
      'proposed',
      'ready',
      'planning',
      'plan-review',
      'in-progress',
      'blocked',
      'in-review',
      'discarded',
    ] as const;
    for (const status of emptyStatuses) {
      const col = root.querySelector(`[data-status-col="${status}"]`);
      expect(col?.classList.contains('is-collapsed'), `${status} should be collapsed`).toBe(true);
      const rail = col?.querySelector('.collapsed-rail');
      expect(rail).not.toBeNull();
      expect(rail?.getAttribute('aria-expanded')).toBe('false');
      expect(rail?.textContent).toContain('0');
    }

    root.querySelector<HTMLElement>('[data-status-col="ready"] .collapsed-rail')!.click();
    await flushAsync();

    const readyExpanded = root.querySelector('[data-status-col="ready"]');
    expect(readyExpanded?.classList.contains('is-collapsed')).toBe(false);
    const collapseBtn = readyExpanded?.querySelector<HTMLElement>(
      '[data-toggle-kanban-col="ready"]',
    );
    expect(collapseBtn?.getAttribute('aria-expanded')).toBe('true');
    expect(uiStateWrites.at(-1)).toMatchObject({ kanbanColumnsExpanded: { ready: true } });

    collapseBtn!.click();
    await flushAsync();
    expect(
      root.querySelector('[data-status-col="ready"]')?.classList.contains('is-collapsed'),
    ).toBe(true);
    expect(uiStateWrites.at(-1)).toMatchObject({ kanbanColumnsExpanded: { ready: false } });
  });

  it('AC4: expands allowed empty columns while dragging and shows why on disallowed empty columns', async () => {
    const snapshot = makeSnapshot([
      makeCard({ id: 'LW-0201', status: 'backlog' }),
      makeCard({ id: 'LW-0202', status: 'done' }),
    ]);
    const requestCalls: Array<{ method: string; payload: unknown }> = [];

    const host: BoardHost = {
      mode: 'sidebar',
      transport: {
        request: async <T>(method: string, payload?: unknown): Promise<T> => {
          requestCalls.push({ method, payload });
          if (method === 'backlog.snapshot') return snapshot as T;
          if (method === 'backlog.getUiState') return {} as T;
          if (method === 'backlog.move') return { ok: true, snapshot } as T;
          return {} as T;
        },
        subscribe: () => () => {},
      },
      actions: { openExternal: vi.fn() },
    };

    const root = createRootWithWidth(1280);
    activeInstance = mountBoard(root, host);
    await flushAsync();

    const card = root.querySelector<HTMLElement>('.kanban-card[data-ticket-id="LW-0201"]')!;
    card.dispatchEvent(new Event('dragstart', { bubbles: true }));
    await flushAsync();

    const readyCol = root.querySelector<HTMLElement>('[data-status-col="ready"]')!;
    expect(readyCol.classList.contains('drop-allowed')).toBe(true);
    expect(readyCol.classList.contains('is-collapsed')).toBe(false);
    expect(readyCol.querySelector('.drop-hint-ok')).not.toBeNull();

    const inReviewCol = root.querySelector<HTMLElement>('[data-status-col="in-review"]')!;
    expect(inReviewCol.classList.contains('drop-disabled')).toBe(true);
    const reasonEl = inReviewCol.querySelector('.drop-hint-no');
    expect(reasonEl).not.toBeNull();
    expect(reasonEl!.textContent?.trim().length).toBeGreaterThan(0);

    readyCol.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    await flushAsync();
    expect(requestCalls).toContainEqual({
      method: 'backlog.move',
      payload: { id: 'LW-0201', to: 'ready' },
    });
  });

  it('AC5: shows an error in the banner when openBoard fails or rejects', async () => {
    const snapshot = makeSnapshot([makeCard({ id: 'LW-0201', status: 'backlog' })]);
    const host: BoardHost = {
      mode: 'sidebar',
      transport: {
        request: async <T>(method: string): Promise<T> => {
          if (method === 'backlog.snapshot') return snapshot as T;
          if (method === 'backlog.getUiState') return {} as T;
          return {} as T;
        },
        subscribe: () => () => {},
      },
      actions: {
        openExternal: vi.fn(),
        openBoard: vi.fn().mockResolvedValueOnce({ ok: false, error: 'Tab limit reached' }),
      },
    };

    const root = createRootWithWidth(320);
    activeInstance = mountBoard(root, host);
    await flushAsync();

    root.querySelector<HTMLElement>('#btn-open-board')!.click();
    await flushAsync();

    const banner = root.querySelector('.banner.banner-danger');
    expect(banner).not.toBeNull();
    expect(banner!.textContent).toContain('Tab limit reached');
  });
});
