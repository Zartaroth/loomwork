import {
  mountBoard,
  normalizeInterfaceLanguage,
  type BoardHost,
  type BoardInstance,
  type BoardMode,
  type OpenBoardResponse,
} from '@loomwork/board-ui';
import type { OrcaFrameApi } from '../types/index.ts';

function getBoardRoot(): HTMLElement {
  const el = document.getElementById('app');
  if (!el) {
    throw new Error('The #app container of the panel is missing.');
  }
  return el;
}

/**
 * The project of a large view is the key its own `board.loomwork` holds. The worker validates it
 * on every request, so the file is only a hint: a file without a key or with a stale one yields
 * null and the view shows no board.
 */
async function readBoardFileProjectKey(orca: OrcaFrameApi): Promise<string | null> {
  try {
    const doc = await orca.document?.get();
    if (!doc || doc.content.kind !== 'text') {
      return null;
    }
    const parsed: unknown = JSON.parse(doc.content.text);
    const key = (parsed as { projectKey?: unknown } | null)?.projectKey;
    return typeof key === 'string' && key.length > 0 ? key : null;
  } catch {
    return null;
  }
}

function copyWithSelection(text: string): void {
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    document.execCommand('copy');
  } finally {
    area.remove();
  }
}

export function createOrcaBoardHost(mode: BoardMode, orca: OrcaFrameApi): BoardHost {
  return {
    mode,
    locale: orca.locale,
    resolveLanguage: async () => {
      try {
        return normalizeInterfaceLanguage(await orca.settings?.get('language')) ?? 'auto';
      } catch {
        return 'auto';
      }
    },
    ...(mode === 'editor' ? { resolveProjectKey: () => readBoardFileProjectKey(orca) } : {}),
    transport: {
      request: <T = unknown>(method: string, payload?: unknown) =>
        orca.plugin.request<T>(method, payload),
      subscribe: <T = unknown>(event: string, handler: (payload: T) => void) => {
        if (event === 'language') {
          if (!orca.settings?.onDidChange) {
            return () => {};
          }
          const disposable = orca.settings.onDidChange((change) => {
            if (change.key === 'language') {
              void Promise.resolve(orca.settings.get('language'))
                .then((val) => {
                  handler((normalizeInterfaceLanguage(val) ?? 'auto') as T);
                })
                .catch(() => undefined);
            }
          });
          return () => disposable.dispose();
        }
        const disposable =
          event === 'theme'
            ? orca.on('theme', (payload) => handler(payload as T))
            : orca.plugin.on<T>(event, handler);
        return () => disposable.dispose();
      },
    },
    actions: {
      openExternal: async (url: string) => {
        if (orca.shell) {
          await orca.shell.openExternal(url);
        }
      },
      openWorktree: (workspaceId: string) =>
        orca.plugin.request('backlog.openWorktree', { workspaceId }),
      focusWorkerChat: (terminalId: string) =>
        orca.plugin.request('backlog.focusWorkerChat', { terminalId }),
      copyText: async (text: string) => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          copyWithSelection(text);
        }
      },
      ...(mode === 'sidebar'
        ? {
            openBoard: () => orca.plugin.request<OpenBoardResponse>('backlog.openBoard'),
            openProjectBoard: (projectKey: string) =>
              orca.plugin.request<OpenBoardResponse>('backlog.openBoard', { projectKey }),
          }
        : {}),
    },
    ...(mode === 'editor'
      ? {
          onReady: () => {
            if (!orca.document) {
              return;
            }
            // Tell Orca that the custom editor is ready after loading the first snapshot
            void orca.document.get().catch(() => undefined);
            orca.document.onDidChange(() => {});
          },
        }
      : {}),
  };
}

export function mountOrcaBoard(mode: BoardMode, orca: OrcaFrameApi): BoardInstance {
  return mountBoard(getBoardRoot(), createOrcaBoardHost(mode, orca));
}
