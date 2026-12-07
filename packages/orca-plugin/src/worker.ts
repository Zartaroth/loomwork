import { BacklogError, type TicketId } from '../vendor/backlog-core.mjs';
import {
  agentEventToRecord,
  agentSummaryToRecord,
  type TrackedAgentRecord,
} from './domain/agent-status.ts';
import type {
  BacklogSnapshot,
  ConvertProposalPayload,
  CreateTicketPayload,
  EditTicketPayload,
  MoveTicketPayload,
  OpenBoardResponse,
  PanelAckPayload,
  PanelUiState,
  SelectTicketPayload,
  SelectTicketResponse,
} from './protocol.ts';
import type {
  Disposable,
  OrcaWorkerApi,
  WorkspaceContext,
  WorkspaceListItem,
} from './types/orca-api.ts';
import { createTitularBacklogService } from './worker/identity.ts';
import { BacklogDirectoryWatcher, locateBacklog } from './worker/location.ts';
import { BOARD_FILE_NAME, openBacklogBoardTab } from './worker/open-board.ts';
import { PrStatusCache } from './worker/pr-cache.ts';
import { createBacklogSnapshot } from './worker/snapshot.ts';
import { triggerDetachedBacklogSync } from './worker/sync.ts';
import { WorkerUiStateCoordinator } from './worker/ui-state.ts';

export interface WorkerMutationResponse {
  ok: boolean;
  snapshot?: BacklogSnapshot;
  errorCode?: string;
  errorMessage?: string;
}

class BacklogWorkerController {
  private readonly orca: OrcaWorkerApi;
  private readonly prCache = new PrStatusCache();
  private readonly agentRecords = new Map<string, TrackedAgentRecord>();
  private readonly disposables: Disposable[] = [];
  private readonly watcher: BacklogDirectoryWatcher;
  private readonly uiState: WorkerUiStateCoordinator;
  private cachedWorkspaces: WorkspaceListItem[] = [];
  private focusedContext: WorkspaceContext | null = null;
  private lastBacklogDir: string | null = null;
  private lastMainWorktreeDir: string | null = null;
  private suppressWatchUntil = 0;

  constructor(orca: OrcaWorkerApi) {
    this.orca = orca;
    this.uiState = new WorkerUiStateCoordinator(orca);
    this.watcher = new BacklogDirectoryWatcher(() => {
      if (Date.now() < this.suppressWatchUntil) {
        return;
      }
      void this.broadcastSnapshot();
    });
  }

  async start(): Promise<void> {
    await this.prCache.hydrate(this.orca.storage);
    await this.refreshOrcaEnvironment();
    this.registerHandlers();
    this.registerCommands();
    this.registerEvents();
  }

  dispose(): void {
    this.watcher.dispose();
    this.uiState.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }

  private async refreshOrcaEnvironment(): Promise<void> {
    try {
      if (this.orca.host.has('workspace.readContext')) {
        this.focusedContext = await this.orca.host.call('workspace.readContext', {});
      }
    } catch {
      this.focusedContext = null;
    }

    try {
      if (this.orca.host.has('workspace.list')) {
        const res = await this.orca.host.call('workspace.list', { includeStatus: true });
        this.cachedWorkspaces = res.workspaces;
      }
    } catch {
      this.cachedWorkspaces = [];
    }

    await this.refreshAgentsList();
  }

  private async refreshAgentsList(): Promise<void> {
    if (!this.orca.host.has('agents.list')) {
      return;
    }
    const targetIds = new Set<string>();
    if (this.focusedContext?.workspaceId) {
      targetIds.add(this.focusedContext.workspaceId);
    }
    for (const ws of this.cachedWorkspaces) {
      if (ws.hostId === null || ws.hostId === 'local') {
        targetIds.add(ws.id);
      }
    }

    if (targetIds.size === 0) {
      try {
        const res = await this.orca.host.call('agents.list', {});
        for (const agent of res.agents) {
          this.upsertAgentRecord(
            agentSummaryToRecord(agent, this.focusedContext?.workspaceId ?? null),
          );
        }
      } catch {
        // Sin workspace enfocado
      }
      return;
    }

    const supportsWs = this.orca.api.minor >= 10;
    const ids = supportsWs ? [...targetIds].slice(0, 12) : [this.focusedContext?.workspaceId ?? ''];
    await Promise.all(
      ids.map(async (wsId) => {
        try {
          const res = await this.orca.host.call(
            'agents.list',
            supportsWs && wsId ? { workspaceId: wsId } : {},
          );
          for (const agent of res.agents) {
            this.upsertAgentRecord(agentSummaryToRecord(agent, wsId || null));
          }
        } catch {
          // Ignorar errores puntuales
        }
      }),
    );
  }

  private upsertAgentRecord(record: TrackedAgentRecord): void {
    const key =
      record.sessionId ??
      record.terminalId ??
      (record.workspaceId ? `ws:${record.workspaceId}` : `t:${record.updatedAt}`);
    const prev = this.agentRecords.get(key);
    if (!prev || record.updatedAt >= prev.updatedAt) {
      this.agentRecords.set(key, record);
    }
  }

  async buildSnapshot(refreshEnv = false): Promise<BacklogSnapshot> {
    if (refreshEnv) {
      await this.refreshOrcaEnvironment();
    }
    const located = await locateBacklog(this.orca, this.focusedContext, this.cachedWorkspaces);
    this.lastBacklogDir = located.backlogDir;
    this.lastMainWorktreeDir = located.mainWorktreeDir;
    this.watcher.updateTarget(located.backlogDir);

    return createBacklogSnapshot({
      orca: this.orca,
      located,
      agentRecords: [...this.agentRecords.values()],
      workspaces: this.cachedWorkspaces,
      prCache: this.prCache,
      onGithubUrlResolved: () => {},
    });
  }

  private async broadcastSnapshot(): Promise<void> {
    const snapshot = await this.buildSnapshot(false);
    this.orca.panels.post('backlog.updated', snapshot);
  }

  private getTitularService() {
    if (!this.lastBacklogDir) {
      throw new BacklogError(
        'NOT_INITIALIZED',
        'No hay ningún directorio .backlog/ activo para ejecutar la operación.',
      );
    }
    return createTitularBacklogService({
      backlogDir: this.lastBacklogDir,
      mainWorktreeDir: this.lastMainWorktreeDir ?? undefined,
    });
  }

  private async runMutation(fn: () => Promise<void>): Promise<WorkerMutationResponse> {
    try {
      if (!this.lastBacklogDir) {
        await this.buildSnapshot(true);
      }
      this.suppressWatchUntil = Date.now() + 500;
      await fn();
      triggerDetachedBacklogSync({ repoRootDir: this.lastMainWorktreeDir });
      const snapshot = await this.buildSnapshot(false);
      this.orca.panels.post('backlog.updated', snapshot);
      return { ok: true, snapshot };
    } catch (error) {
      if (error instanceof BacklogError) {
        return { ok: false, errorCode: error.code, errorMessage: error.message };
      }
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, errorCode: 'UNKNOWN_ERROR', errorMessage: message };
    }
  }

  private registerHandlers(): void {
    this.disposables.push(
      this.orca.panels.handle('backlog.snapshot', async () => this.buildSnapshot(true)),
      this.orca.panels.handle('backlog.refresh', async () => this.buildSnapshot(true)),

      this.orca.panels.handle<CreateTicketPayload, WorkerMutationResponse>(
        'backlog.create',
        async (input) =>
          this.runMutation(() =>
            this.getTitularService()
              .create(input)
              .then(() => undefined),
          ),
      ),

      this.orca.panels.handle<EditTicketPayload, WorkerMutationResponse>(
        'backlog.edit',
        async (input) =>
          this.runMutation(async () => {
            const { id, ...patch } = input;
            await this.getTitularService().edit(id, patch);
          }),
      ),

      this.orca.panels.handle<MoveTicketPayload, WorkerMutationResponse>(
        'backlog.move',
        async (input) =>
          this.runMutation(async () => {
            await this.getTitularService().move(input.id, input.to, {
              reason: input.reason,
              pr: input.pr,
              branch: input.branch,
            });
          }),
      ),

      this.orca.panels.handle<{ id: TicketId }, WorkerMutationResponse>(
        'backlog.approve',
        async (input) =>
          this.runMutation(() =>
            this.getTitularService()
              .approve(input.id)
              .then(() => undefined),
          ),
      ),

      this.orca.panels.handle<{ id: TicketId; reason: string }, WorkerMutationResponse>(
        'backlog.reject',
        async (input) =>
          this.runMutation(() =>
            this.getTitularService()
              .reject(input.id, input.reason)
              .then(() => undefined),
          ),
      ),

      this.orca.panels.handle<ConvertProposalPayload, WorkerMutationResponse>(
        'backlog.convertProposal',
        async (input) =>
          this.runMutation(async () => {
            const service = this.getTitularService();
            await service.edit(input.id, {
              parent: input.parent,
              type: input.type,
              phase: input.phase,
              area: input.area,
              agent: input.agent,
              size: input.size,
              priority: input.priority,
            });
            await service.approve(input.id);
            if (input.markReady) {
              await service.move(input.id, 'ready');
            }
          }),
      ),

      this.orca.panels.handle<{ id: TicketId; text: string }, WorkerMutationResponse>(
        'backlog.comment',
        async (input) =>
          this.runMutation(() =>
            this.getTitularService()
              .comment(input.id, input.text)
              .then(() => undefined),
          ),
      ),

      this.orca.panels.handle<{ workspaceId: string }, { ok: boolean; error?: string }>(
        'backlog.openWorktree',
        async (input) => {
          if (!this.orca.host.has('workspace.open')) {
            return { ok: false, error: 'Esta versión de Orca no soporta abrir worktrees.' };
          }
          try {
            await this.orca.host.call('workspace.open', { workspaceId: input.workspaceId });
            return { ok: true };
          } catch (error) {
            return { ok: false, error: error instanceof Error ? error.message : String(error) };
          }
        },
      ),

      this.orca.panels.handle<{ terminalId: string }, { ok: boolean; error?: string }>(
        'backlog.focusWorkerChat',
        async (input) => {
          if (!this.orca.host.has('terminal.focus')) {
            return { ok: false, error: 'Esta versión de Orca no soporta enfocar terminales.' };
          }
          try {
            const res = await this.orca.host.call('terminal.focus', {
              terminalId: input.terminalId,
            });
            return { ok: res.focused };
          } catch (error) {
            return { ok: false, error: error instanceof Error ? error.message : String(error) };
          }
        },
      ),

      this.orca.panels.handle<Record<string, never>, PanelUiState>('backlog.getUiState', async () =>
        this.uiState.getUiState(),
      ),

      this.orca.panels.handle<PanelUiState, { ok: true }>('backlog.setUiState', async (input) => {
        const merged = await this.uiState.setUiState(input);
        this.orca.panels.post('backlog.uiState', merged);
        return { ok: true };
      }),

      this.orca.panels.handle<PanelAckPayload, { ok: true }>('backlog.panelAck', async (input) => {
        this.uiState.ackPanelProbe(input.probeId, input.visible);
        return { ok: true };
      }),

      this.orca.panels.handle<SelectTicketPayload, SelectTicketResponse>(
        'backlog.selectTicket',
        async (input) => this.uiState.selectTicket(input),
      ),

      this.orca.panels.handle<Record<string, never>, OpenBoardResponse>(
        'backlog.openBoard',
        async () => this.openBoard(),
      ),

      this.orca.panels.handle<{ path: string }, BacklogSnapshot>(
        'backlog.setBacklogPath',
        async (input) => {
          await this.orca.settings.set('backlogPath', input.path);
          return this.buildSnapshot(true);
        },
      ),
    );
  }

  private registerCommands(): void {
    this.disposables.push(
      this.orca.commands.register('openBoard', async () => {
        const res = await this.openBoard();
        if (!res.ok) {
          throw new Error(res.error ?? 'No se pudo abrir el tablero del backlog.');
        }
        return `Tablero abierto: ${res.path ?? BOARD_FILE_NAME}`;
      }),
    );
  }

  async openBoard(): Promise<OpenBoardResponse> {
    await this.refreshOrcaEnvironment();
    const located = await locateBacklog(this.orca, this.focusedContext, this.cachedWorkspaces);
    this.lastBacklogDir = located.backlogDir;
    this.lastMainWorktreeDir = located.mainWorktreeDir;
    return openBacklogBoardTab({
      orca: this.orca,
      located,
      focusedContext: this.focusedContext,
      workspaces: this.cachedWorkspaces,
      onBeforeCreateFile: () => {
        this.suppressWatchUntil = Date.now() + 500;
      },
    });
  }

  private registerEvents(): void {
    this.disposables.push(
      this.orca.events.on('agent.status.changed', async (payload) => {
        this.upsertAgentRecord(agentEventToRecord(payload));
        await this.broadcastSnapshot();
      }),

      this.orca.events.on('workspace.changed', async (payload) => {
        this.focusedContext = payload.context;
        await this.refreshOrcaEnvironment();
        await this.broadcastSnapshot();
      }),

      this.orca.settings.onDidChange((change) => {
        if (change.key === 'backlogPath') {
          void this.buildSnapshot(true).then((snapshot) => {
            this.orca.panels.post('backlog.updated', snapshot);
          });
        }
      }),
    );
  }
}

let activeController: BacklogWorkerController | null = null;

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  activeController?.dispose();
  activeController = new BacklogWorkerController(orca);
  await activeController.start();
  orca.log('Plugin Fivold Backlog iniciado con actor explícito titular.');
}

export function deactivate(): void {
  activeController?.dispose();
  activeController = null;
}
