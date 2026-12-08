import { BacklogError } from '../../vendor/backlog-core.mjs';
import type { TrackedAgentRecord } from '../domain/index.ts';
import type { BacklogSnapshot, OpenBoardResponse } from '@loomwork/board-ui';
import type {
  Disposable,
  OrcaWorkerApi,
  WorkspaceContext,
  WorkspaceListItem,
} from '../types/index.ts';
import { refreshTrackedAgents, upsertTrackedAgentRecord } from './agent-tracker.ts';
import {
  registerWorkerCommandsAndEvents,
  registerWorkerPanelHandlers,
  type WorkerHandlerHost,
} from './handlers.ts';
import { createOwnerBacklogService } from './identity.ts';
import { BacklogDirectoryWatcher, locateBacklog } from './location.ts';
import { openBacklogBoardTab } from './open-board.ts';
import { PrStatusCache } from './pr-cache.ts';
import { createBacklogSnapshot } from './snapshot.ts';
import { triggerDetachedBacklogSync } from './sync.ts';
import { WorkerUiStateCoordinator } from './ui-state.ts';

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
    const host = this.createHandlerHost();
    this.disposables.push(
      ...registerWorkerPanelHandlers(host),
      ...registerWorkerCommandsAndEvents(host),
    );
  }

  dispose(): void {
    this.watcher.dispose();
    this.uiState.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }

  private createHandlerHost(): WorkerHandlerHost {
    return {
      orca: this.orca,
      uiState: this.uiState,
      buildSnapshot: (refreshEnv = false) => this.buildSnapshot(refreshEnv),
      broadcastSnapshot: () => this.broadcastSnapshot(),
      getOwnerService: () => this.getOwnerService(),
      runMutation: (fn) => this.runMutation(fn),
      openBoard: () => this.openBoard(),
      upsertAgentRecord: (record) => upsertTrackedAgentRecord(this.agentRecords, record),
      setFocusedContext: (context) => {
        this.focusedContext = context;
      },
      refreshEnvironment: () => this.refreshOrcaEnvironment(),
    };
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

    await refreshTrackedAgents(
      this.orca,
      this.focusedContext,
      this.cachedWorkspaces,
      this.agentRecords,
    );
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

  private getOwnerService() {
    if (!this.lastBacklogDir) {
      throw new BacklogError(
        'NOT_INITIALIZED',
        'There is no active .loomwork/ directory to run the operation.',
      );
    }
    return createOwnerBacklogService({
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
      triggerDetachedBacklogSync({
        repoRootDir: this.lastMainWorktreeDir,
        log: (message) => this.orca.log(message),
      });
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
}

let activeController: BacklogWorkerController | null = null;

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  activeController?.dispose();
  activeController = new BacklogWorkerController(orca);
  await activeController.start();
  orca.log('Loomwork Backlog plugin started with explicit actor owner.');
}

export function deactivate(): void {
  activeController?.dispose();
  activeController = null;
}
