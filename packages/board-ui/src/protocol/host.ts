import type { OpenBoardResponse } from './types.ts';

export type BoardMode = 'sidebar' | 'editor';

export type Unsubscribe = () => void;

export interface BoardTransport {
  request<T = unknown>(method: string, payload?: unknown): Promise<T>;
  subscribe<T = unknown>(event: string, handler: (payload: T) => void): Unsubscribe;
}

export interface BoardHostActions {
  openExternal(url: string): void | Promise<unknown>;
  openWorktree?: (workspaceId: string) => void | Promise<unknown>;
  focusWorkerChat?: (terminalId: string) => void | Promise<unknown>;
  openBoard?: () => void | Promise<OpenBoardResponse | void>;
}

export interface BoardCapabilities {
  openWorktree: boolean;
  focusWorkerChat: boolean;
  openBoard: boolean;
}

export interface BoardHost {
  mode: BoardMode;
  transport: BoardTransport;
  actions: BoardHostActions;
  /** Hides every control that writes (drag and drop, buttons, forms). The local board leaves it off. */
  readOnly?: boolean;
  onReady?: () => void;
}

export interface BoardInstance {
  unmount: () => void;
}
