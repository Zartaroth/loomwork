import {
  mountBoard,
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

export function createOrcaBoardHost(mode: BoardMode, orca: OrcaFrameApi): BoardHost {
  return {
    mode,
    transport: {
      request: <T = unknown>(method: string, payload?: unknown) =>
        orca.plugin.request<T>(method, payload),
      subscribe: <T = unknown>(event: string, handler: (payload: T) => void) => {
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
      ...(mode === 'sidebar'
        ? {
            openBoard: () => orca.plugin.request<OpenBoardResponse>('backlog.openBoard'),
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
