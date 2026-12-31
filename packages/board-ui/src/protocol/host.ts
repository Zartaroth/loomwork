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
  /** Opens the large view of another project's board (the set-up screen lists them). */
  openProjectBoard?: (projectKey: string) => void | Promise<OpenBoardResponse | void>;
  /** Copies text to the clipboard; the board falls back to the browser clipboard when absent. */
  copyText?: (text: string) => void | Promise<unknown>;
}

export interface BoardCapabilities {
  openWorktree: boolean;
  focusWorkerChat: boolean;
  openBoard: boolean;
  openProjectBoard: boolean;
}

export interface BoardHost {
  mode: BoardMode;
  transport: BoardTransport;
  actions: BoardHostActions;
  /** Hides every control that writes (drag and drop, buttons, forms). The local board leaves it off. */
  readOnly?: boolean;
  /**
   * A surface bound to one project for its whole life (the large view). It resolves the key once;
   * `null` means the surface cannot tell its project and shows no board. Without it the surface
   * follows the project the host reports as active.
   */
  resolveProjectKey?: () => Promise<string | null>;
  /** Language of the host, for screens that have no backlog language yet. */
  locale?: string;
  onReady?: () => void;
}

export interface BoardInstance {
  unmount: () => void;
}
