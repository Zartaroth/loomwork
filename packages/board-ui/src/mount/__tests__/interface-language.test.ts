// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildBacklogConfig,
  getAllowedTransitions,
  OrcaActorResolver,
  type TicketFrontmatter,
} from '@loomwork/core';
import {
  mountBoard,
  type BacklogSnapshot,
  type BoardHost,
  type BoardInstance,
  type TicketCardDto,
} from '../../index.ts';
import { OWNER_ACTOR } from '../../test-support/index.ts';

function makeConfig(language: 'en' | 'es', customReviewColumn?: string) {
  const config = buildBacklogConfig({
    name: 'loomwork',
    prefix: 'LW',
    language,
    areas: ['board-ui', 'core'],
  });
  if (customReviewColumn) {
    config.statuses = config.statuses.map((s) =>
      s.id === 'in-review' ? { ...s, column: customReviewColumn } : s,
    );
  }
  return config;
}

function makeCard(
  overrides: Partial<TicketFrontmatter> & { dorFail?: boolean } = {},
): TicketCardDto {
  const { dorFail, ...fmOverrides } = overrides;
  const fm: TicketFrontmatter = {
    id: 'LW-0059',
    title: 'Interface language support',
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
    branch: 'feature/interface-language',
    pr: null,
    github: null,
    created: { at: '2026-12-30T10:00:00.000Z', by: 'orchestrator' },
    history: [
      { at: '2026-12-30T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
    ],
    ...fmOverrides,
  };

  const byId = new Map([[fm.id, fm]]);
  const baseTransitions = getAllowedTransitions(fm, OWNER_ACTOR, byId);
  const dorReason = 'Definition of Ready: sections: missing Context; done-when: missing AC';
  const allowedTransitions = dorFail
    ? baseTransitions.map((t) =>
        t.to === 'ready' ? { ...t, allowed: false, reason: dorReason } : t,
      )
    : baseTransitions;

  return {
    frontmatter: fm,
    body: '### Objective\nTest.\n',
    sections: { spec: '### Objective\nTest.', plan: '', log: '', report: '' },
    allowedTransitions,
    depsInfo: [],
    pendingDepsCount: 0,
    liveAgent: null,
    prStatus: null,
    links: { prUrl: null, worktreeWorkspaceId: null, workerTerminalId: null },
    permissions: { edit: true, comment: true, approve: true, reject: true },
    dor: dorFail
      ? {
          ticketId: fm.id,
          ready: false,
          critical: false,
          rules: [
            {
              id: 'sections',
              ok: false,
              message: 'Missing or empty Spec sections (### headings): context.',
            },
            {
              id: 'done-when',
              ok: false,
              message: '"Done when" needs at least one checkbox (- [ ] AC1 …).',
            },
          ],
        }
      : undefined,
  };
}

function makeSnapshot(options: {
  projectLanguage: 'en' | 'es';
  customReviewColumn?: string;
  cards?: TicketCardDto[];
}): BacklogSnapshot {
  return {
    status: 'ready',
    projectKey: '/tmp/repo/.loomwork',
    active: true,
    backlogDir: '/tmp/repo/.loomwork',
    mainWorktreeDir: '/tmp/repo',
    source: 'workspace',
    language: options.projectLanguage,
    actor: OWNER_ACTOR,
    config: makeConfig(options.projectLanguage, options.customReviewColumn),
    tickets: options.cards ?? [makeCard({ dorFail: true })],
    checkIssuesCount: 0,
    updatedAt: '2026-12-30T12:00:00.000Z',
  };
}

function createRoot(width = 1280): HTMLElement {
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
  await new Promise((resolve) => setTimeout(resolve, 20));
}

let activeInstance: BoardInstance | null = null;

afterEach(() => {
  activeInstance?.unmount();
  activeInstance = null;
  document.body.innerHTML = '';
  document.documentElement.lang = 'en';
});

describe('LW-0059 interface language for board-ui', () => {
  it('AC1: given an English project and Spanish interface, translates board, detail, forms, errors and known columns while keeping custom names and document lang', async () => {
    const snapshot = makeSnapshot({
      projectLanguage: 'en',
      customReviewColumn: 'QA Gate',
      cards: [makeCard({ id: 'LW-0059', status: 'backlog', dorFail: true })],
    });
    const host = {
      mode: 'sidebar',
      language: 'es',
      locale: 'en-US',
      transport: {
        request: async <T>(method: string): Promise<T> => {
          if (method === 'backlog.snapshot') return snapshot as T;
          if (method === 'backlog.getUiState') return {} as T;
          if (method === 'backlog.move') {
            return {
              ok: false,
              errorCode: 'PROJECT_MISMATCH',
              errorMessage:
                'This board belongs to a project that is not open in Orca any more. Open it again from the project.',
            } as T;
          }
          if (method === 'backlog.selectTicket') {
            return { ok: true, selectedTicketId: 'LW-0059', panelVisible: true } as T;
          }
          return {} as T;
        },
        subscribe: () => () => {},
      },
      actions: { openExternal: vi.fn() },
    } as unknown as BoardHost;

    const root = createRoot(1280);
    activeInstance = mountBoard(root, host);
    await flushAsync();

    // Document lang updated
    expect(document.documentElement.lang).toBe('es');

    // Known status columns are translated even when config.statuses has English defaults;
    // custom column name is preserved as written.
    expect(root.querySelector('[data-status-col="ready"]')?.textContent).toContain('Listo');
    expect(root.querySelector('[data-status-col="in-progress"]')?.textContent).toContain(
      'En curso',
    );
    expect(root.querySelector('[data-status-col="done"]')?.textContent).toContain('Hecho');
    expect(root.querySelector('[data-status-col="in-review"]')?.textContent).toContain('QA Gate');
    expect(root.textContent).toContain('Propuestas');
    expect(root.textContent).toContain('+ Nuevo');

    // Open detail drawer -> Spanish labels and translated blocked transition / DoR
    root.querySelector<HTMLElement>('.kanban-card[data-ticket-id="LW-0059"]')!.click();
    await flushAsync();
    const drawer = root.querySelector('.side-drawer')!;
    expect(drawer.textContent).toContain('Acciones permitidas');
    expect(drawer.textContent).toContain('Prioridad');
    expect(drawer.textContent).toContain('Alta');

    // Open create form -> Spanish labels
    root.querySelector<HTMLElement>('#btn-new-ticket')!.click();
    await flushAsync();
    expect(root.querySelector('.modal-card')?.textContent).toContain('Crear ticket en backlog');
    expect(root.querySelector('[data-close-modal]')?.getAttribute('aria-label')).toBe(
      'Cerrar diálogo',
    );
    root.querySelector<HTMLElement>('[data-close-modal]')!.click();
    await flushAsync();

    // Trigger backend PROJECT_MISMATCH error -> Spanish error banner
    root.querySelector<HTMLElement>('[data-transition-to="discarded"]')!.click();
    await flushAsync();
    const form = root.querySelector<HTMLFormElement>('#modal-transition-form')!;
    form.querySelector<HTMLTextAreaElement>('textarea[name="reason"]')!.value = 'Motivo';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flushAsync();
    expect(root.querySelector('.banner.banner-danger')?.textContent).toContain(
      'Operación denegada',
    );
    expect(root.querySelector('.banner.banner-danger')?.textContent).toContain('abierto');

    // Project config was never mutated
    expect(snapshot.config?.project.language).toBe('en');
  });

  it('AC2: changing the language redraws the open view without losing an unsent draft in detail comment or modal form', async () => {
    const snapshot = makeSnapshot({ projectLanguage: 'en' });
    let onLanguageChange: ((lang: string) => void) | null = null;
    const setLanguage = vi.fn();

    const host = {
      mode: 'sidebar',
      language: 'en',
      transport: {
        request: async <T>(method: string): Promise<T> => {
          if (method === 'backlog.snapshot') return snapshot as T;
          if (method === 'backlog.getUiState') return {} as T;
          if (method === 'backlog.selectTicket') {
            return { ok: true, selectedTicketId: 'LW-0059', panelVisible: true } as T;
          }
          return {} as T;
        },
        subscribe: <T>(event: string, handler: (payload: T) => void) => {
          if (event === 'language') {
            onLanguageChange = handler as unknown as (lang: string) => void;
          }
          return () => {};
        },
      },
      actions: {
        openExternal: vi.fn(),
        setLanguage,
      },
    } as unknown as BoardHost;

    const root = createRoot(1280);
    activeInstance = mountBoard(root, host);
    await flushAsync();

    // 1. Open detail drawer and write an unsent comment draft
    root.querySelector<HTMLElement>('.kanban-card[data-ticket-id="LW-0059"]')!.click();
    await flushAsync();
    const commentInput = root.querySelector<HTMLInputElement>('#comment-input')!;
    commentInput.value = 'Unsent owner comment draft';

    // Click ES button in header
    const esBtn = root.querySelector<HTMLElement>('[data-set-language="es"]');
    expect(esBtn).not.toBeNull();
    esBtn!.click();
    await flushAsync();

    expect(setLanguage).toHaveBeenCalledWith('es');
    expect(document.documentElement.lang).toBe('es');
    expect(root.querySelector('.side-drawer')?.textContent).toContain('Acciones permitidas');
    expect(root.querySelector<HTMLInputElement>('#comment-input')?.value).toBe(
      'Unsent owner comment draft',
    );

    // 2. Open create modal, type unsent title & spec draft, then switch language via host event
    root.querySelector<HTMLElement>('#btn-new-ticket')!.click();
    await flushAsync();
    root.querySelector<HTMLInputElement>('#modal-ticket-form input[name="title"]')!.value =
      'Draft ticket title';
    root.querySelector<HTMLTextAreaElement>('#modal-ticket-form textarea[name="body"]')!.value =
      'Custom unsent spec body';

    (onLanguageChange as ((lang: string) => void) | null)?.('en');
    await flushAsync();

    expect(document.documentElement.lang).toBe('en');
    expect(root.querySelector('.modal-card')?.textContent).toContain('Create ticket in backlog');
    expect(
      root.querySelector<HTMLInputElement>('#modal-ticket-form input[name="title"]')?.value,
    ).toBe('Draft ticket title');
    expect(
      root.querySelector<HTMLTextAreaElement>('#modal-ticket-form textarea[name="body"]')?.value,
    ).toBe('Custom unsent spec body');
  });

  it('AC3: auto follows host/browser locale when supported and falls back to project.language otherwise', async () => {
    const mountWithLocale = async (
      locale: string | undefined,
      projectLanguage: 'en' | 'es',
    ): Promise<string> => {
      activeInstance?.unmount();
      const snapshot = makeSnapshot({ projectLanguage });
      const host = {
        mode: 'sidebar',
        language: 'auto',
        locale,
        transport: {
          request: async <T>(method: string): Promise<T> => {
            if (method === 'backlog.snapshot') return snapshot as T;
            if (method === 'backlog.getUiState') return {} as T;
            return {} as T;
          },
          subscribe: () => () => {},
        },
        actions: { openExternal: vi.fn() },
      } as unknown as BoardHost;
      const root = createRoot(1280);
      activeInstance = mountBoard(root, host);
      await flushAsync();
      return document.documentElement.lang;
    };

    // Host locale wins when supported ('es-ES' on English project -> 'es', 'en-GB' on Spanish project -> 'en')
    expect(await mountWithLocale('es-ES', 'en')).toBe('es');
    expect(await mountWithLocale('en-GB', 'es')).toBe('en');

    // Unsupported or missing locale falls back to project.language
    expect(await mountWithLocale('fr-FR', 'es')).toBe('es');
    expect(await mountWithLocale(undefined, 'es')).toBe('es');
    expect(await mountWithLocale('fr-FR', 'en')).toBe('en');
  });

  it('reports manual mode actor reason in English instead of Spanish', async () => {
    const resolver = new OrcaActorResolver({
      env: { LOOMWORK_ROLE: 'orchestrator' },
    });
    const ctx = await resolver.resolveActor([]);
    expect(ctx.reason).toBe('Manual mode: LOOMWORK_ROLE=orchestrator.');
  });
});
