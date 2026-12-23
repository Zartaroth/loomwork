export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface Disposable {
  dispose(): void;
}

export interface HostApiVersion {
  readonly major: number;
  readonly minor: number;
}

export interface WorkspaceContext {
  workspaceId?: string;
  branch: string;
  displayName: string;
  terminals: Array<{ id: string; title?: string }>;
}

export interface WorkspaceListItem {
  id: string;
  kind: 'worktree' | 'folder';
  name: string;
  project?: string | null;
  projectId?: string | null;
  path: string;
  branch: string | null;
  hostId: string | null;
  status?: {
    state: 'working' | 'permission' | 'done' | 'active' | 'inactive';
    unread: boolean;
    terminalCount: number;
    lastActivityAt: number | null;
  };
}

export interface OrcaAgentSummary {
  terminalId: string | null;
  title: string | null;
  agent: string | null;
  state: 'working' | 'blocked' | 'waiting' | 'done';
  stateStartedAt: number;
  sessionId?: string | null;
  task?: { title: string } | null;
}

export interface AgentStatusChangedPayload {
  workspaceId: string | null;
  workspaceListId?: string;
  paneKey: string;
  terminalId?: string;
  title?: string;
  state: 'working' | 'blocked' | 'waiting' | 'done';
  receivedAt: number;
  mainAgent?: {
    state: 'working' | 'blocked' | 'waiting' | 'done';
    outcome?: string;
    stateStartedAt: number;
  };
  sessionId?: string;
}

export interface WorkspaceChangedPayload {
  context: WorkspaceContext | null;
}

export interface StorageApi {
  get(key: string): Promise<JsonValue | null>;
  set(key: string, value: JsonValue): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
  onDidChange(listener: (change: { key: string }) => void): Disposable;
}

export interface SettingsApi {
  get(): Promise<Record<string, JsonValue>>;
  get(key: string): Promise<JsonValue | undefined>;
  set(key: string, value: JsonValue): Promise<void>;
  onDidChange(listener: (change: { key: string }) => void): Disposable;
}

export interface WorkerHostApi {
  has(method: string): boolean;
  call(
    method: 'workspace.readContext',
    params?: Record<string, never>,
  ): Promise<WorkspaceContext | null>;
  call(
    method: 'workspace.list',
    params?: { includeStatus?: boolean },
  ): Promise<{ workspaces: WorkspaceListItem[]; truncated: boolean; statusTruncated?: boolean }>;
  call(method: 'workspace.open', params: { workspaceId: string }): Promise<{ opened: true }>;
  call(
    method: 'editor.open',
    params: { workspaceId: string; path: string },
  ): Promise<{ opened: true }>;
  call(
    method: 'agents.list',
    params?: { workspaceId?: string },
  ): Promise<{ agents: OrcaAgentSummary[] }>;
  call(
    method: 'terminal.list',
    params: { workspaceId: string },
  ): Promise<{ terminals: Array<{ id: string; title?: string }>; truncated: boolean }>;
  call(method: 'terminal.focus', params: { terminalId: string }): Promise<{ focused: boolean }>;
  call(method: string, params?: unknown): Promise<unknown>;
}

export interface PanelCaller {
  id: string;
  surface: 'panel' | 'editor';
  contributionId: string;
}

export interface PanelRequestContext {
  panel: PanelCaller;
  signal: AbortSignal;
}

export interface OrcaWorkerApi {
  readonly api: HostApiVersion;
  readonly commands: {
    register(
      commandId: string,
      handler: (args: unknown, context: { signal: AbortSignal }) => unknown,
    ): Disposable;
  };
  readonly events: {
    on(
      event: 'agent.status.changed',
      handler: (payload: AgentStatusChangedPayload) => void | Promise<void>,
    ): Disposable;
    on(
      event: 'workspace.changed',
      handler: (payload: WorkspaceChangedPayload) => void | Promise<void>,
    ): Disposable;
  };
  readonly host: WorkerHostApi;
  readonly panels: {
    handle<I = unknown, O = unknown>(
      name: string,
      handler: (input: I, context: PanelRequestContext) => O | Promise<O>,
    ): Disposable;
    post(event: string, payload?: unknown, options?: { panel?: string }): void;
  };
  readonly storage: StorageApi;
  readonly settings: SettingsApi;
  readonly grantedCapabilities: readonly string[];
  log(message: string): void;
}

export interface OrcaFrameApi {
  readonly api: HostApiVersion;
  readonly locale: string;
  readonly host: {
    has(method: string): boolean;
    call(method: string, params?: unknown): Promise<unknown>;
  };
  on(event: 'theme', handler: (payload: { colorScheme: 'light' | 'dark' }) => unknown): Disposable;
  on(event: string, handler: (payload: unknown) => unknown): Disposable;
  readonly plugin: {
    request<O = unknown>(
      name: string,
      input?: unknown,
      options?: { signal?: AbortSignal; timeoutMs?: number },
    ): Promise<O>;
    on<P = unknown>(event: string, handler: (payload: P) => void): Disposable;
  };
  readonly storage: StorageApi;
  readonly settings: SettingsApi;
  readonly shell?: {
    openExternal(
      url: string,
    ): Promise<{ opened: boolean; reason?: 'cancelled' | 'consent-unavailable' }>;
  };
  readonly document?: {
    get(): Promise<{
      version: number;
      readOnly: boolean;
      content: { kind: 'text'; text: string } | { kind: 'bytes'; bytes: ArrayBuffer };
    }>;
    onDidChange(
      handler: (doc: {
        version: number;
        readOnly: boolean;
        content: { kind: 'text'; text: string } | { kind: 'bytes'; bytes: ArrayBuffer };
      }) => void,
    ): Disposable;
  };
}
