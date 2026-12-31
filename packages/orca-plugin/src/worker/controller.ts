import {
  executeBacklogMutation,
  formatMutationError,
  readProjectKey,
} from '@loomwork/board-ui/backend';
import type { BacklogSnapshot, OpenBoardPayload, OpenBoardResponse } from '@loomwork/board-ui';
import type { TrackedAgentRecord } from '../domain/index.ts';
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
import { openBacklogBoardTab } from './open-board.ts';
import { PrStatusCache } from './pr-cache.ts';
import { ProjectMismatchError } from './projects/errors.ts';
import { ProjectRegistry, type ProjectLocation } from './projects/registry.ts';
import { ProjectWatchers } from './projects/watchers.ts';
import { createProjectSnapshot } from './snapshot.ts';
import { triggerDetachedBacklogSync } from './sync.ts';
import { WorkerUiStateCoordinator } from './ui-state.ts';

export interface WorkerMutationResponse {
  ok: boolean;
  snapshot?: BacklogSnapshot;
  errorCode?: string;
  errorMessage?: string;
}

const MISMATCH_MESSAGE =
  'This board belongs to a project that is not open in Orca any more. Open it again from the project.';

class BacklogWorkerController {
  private readonly orca: OrcaWorkerApi;
  private readonly prCache = new PrStatusCache();
  private readonly agentRecords = new Map<string, TrackedAgentRecord>();
  private readonly disposables: Disposable[] = [];
  private readonly watchers: ProjectWatchers;
  private readonly registry: ProjectRegistry;
  private readonly uiState: WorkerUiStateCoordinator;
  private cachedWorkspaces: WorkspaceListItem[] = [];
  private focusedContext: WorkspaceContext | null = null;
  private ready: Promise<void> | null = null;

  constructor(orca: OrcaWorkerApi) {
    this.orca = orca;
    this.uiState = new WorkerUiStateCoordinator(orca);
    this.registry = new ProjectRegistry(orca);
    this.watchers = new ProjectWatchers((location) => {
      void this.broadcastLocation(location);
    });
  }

  async start(): Promise<void> {
    await this.refreshOrcaEnvironment();
    const host = this.createHandlerHost();
    this.disposables.push(
      ...registerWorkerPanelHandlers(host),
      ...registerWorkerCommandsAndEvents(host),
    );
  }

  dispose(): void {
    this.watchers.dispose();
    this.uiState.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }

  /** Loads the PR cache and drops what the old version stored without a project, once. */
  private ensureReady(): Promise<void> {
    this.ready ??= (async () => {
      await this.prCache.hydrate(this.orca.storage);
      await this.uiState.dropLegacyState();
    })();
    return this.ready;
  }

  private createHandlerHost(): WorkerHandlerHost {
    return {
      orca: this.orca,
      uiState: this.uiState,
      readSnapshot: (input) => this.readSnapshot(input),
      activeSnapshot: () => this.activeSnapshot(true),
      broadcastSnapshots: () => this.broadcastSnapshots(),
      requireProject: (key) => this.requireProject(key),
      runMutation: (method, input) => this.runMutation(method, input),
      openBoard: (input) => this.openBoard(input),
      upsertAgentRecord: (record) => upsertTrackedAgentRecord(this.agentRecords, record),
      setFocusedContext: (context) => {
        this.focusedContext = context;
        this.registry.update(context, this.cachedWorkspaces);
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
    this.registry.update(this.focusedContext, this.cachedWorkspaces);

    await refreshTrackedAgents(
      this.orca,
      this.focusedContext,
      this.cachedWorkspaces,
      this.agentRecords,
    );
  }

  /** The location of a key the worker knows; looks again after refreshing the host state once. */
  private async findProject(key: string | null): Promise<ProjectLocation | null> {
    const known = await this.registry.lookup(key);
    if (known || !key) {
      return known;
    }
    await this.refreshOrcaEnvironment();
    return this.registry.lookup(key);
  }

  private async requireProject(key: string | null): Promise<ProjectLocation> {
    const location = await this.findProject(key);
    if (!location) {
      throw new ProjectMismatchError();
    }
    return location;
  }

  private async snapshotOf(location: ProjectLocation): Promise<BacklogSnapshot> {
    await this.ensureReady();
    this.watchers.ensure(location);
    const snapshot = await createProjectSnapshot({
      orca: this.orca,
      location,
      active: false,
      agentRecords: [...this.agentRecords.values()],
      projectWorkspaces: await this.registry.workspacesOf(location),
      prCache: this.prCache,
      onPrUpdated: (projectKey, updates) => {
        this.orca.panels.post('backlog.prUpdated', { projectKey, prStates: updates });
      },
    });
    // Decided now, not when the build started: the focus may have moved while it loaded
    const current = await this.registry.resolveActive();
    return {
      ...snapshot,
      active: current.kind === 'board' && current.location.key === location.key,
    };
  }

  /** The project the user is looking at: its board, or the screen for a project without one. */
  private async activeSnapshot(refreshEnv: boolean): Promise<BacklogSnapshot> {
    if (refreshEnv) {
      await this.refreshOrcaEnvironment();
    }
    const active = await this.registry.resolveActive();
    if (active.kind === 'board') {
      return this.snapshotOf(active.location);
    }
    const snapshot = await createProjectSnapshot({
      orca: this.orca,
      location: null,
      active: false,
      project: active.project,
      otherBoards: await this.registry.otherBoards(null),
      errorMessage: active.errorMessage,
      agentRecords: [],
      projectWorkspaces: [],
      prCache: this.prCache,
      onPrUpdated: () => {},
    });
    const current = await this.registry.resolveActive();
    return {
      ...snapshot,
      active: current.kind === 'none' && current.project?.path === active.project?.path,
    };
  }

  private async readSnapshot(input: unknown): Promise<BacklogSnapshot> {
    const asksForProject = Boolean(input) && typeof input === 'object' && 'projectKey' in input!;
    if (!asksForProject) {
      return this.activeSnapshot(true);
    }
    const key = readProjectKey(input);
    const location = await this.findProject(key);
    if (location) {
      return this.snapshotOf(location);
    }
    return createProjectSnapshot({
      orca: this.orca,
      location: null,
      active: false,
      errorMessage: MISMATCH_MESSAGE,
      errorCode: 'PROJECT_MISMATCH',
      requestedKey: key,
      agentRecords: [],
      projectWorkspaces: [],
      prCache: this.prCache,
      onPrUpdated: () => {},
    });
  }

  private async broadcastLocation(location: ProjectLocation): Promise<void> {
    this.orca.panels.post('backlog.updated', await this.snapshotOf(location));
  }

  /** The active project and every project a surface watches, each marked with its own key. */
  private async broadcastSnapshots(): Promise<void> {
    const active = await this.activeSnapshot(false);
    this.orca.panels.post('backlog.updated', active);
    for (const location of this.watchers.locations()) {
      if (location.key !== active.projectKey) {
        await this.broadcastLocation(location);
      }
    }
  }

  private async runMutation(method: string, input: unknown): Promise<WorkerMutationResponse> {
    try {
      const location = await this.requireProject(readProjectKey(input));
      this.watchers.ensure(location);
      this.watchers.suppress(location.key, 500);
      await executeBacklogMutation(
        createOwnerBacklogService({
          backlogDir: location.backlogDir,
          mainWorktreeDir: location.mainWorktreeDir,
        }),
        method as Parameters<typeof executeBacklogMutation>[1],
        input,
      );
      triggerDetachedBacklogSync({
        repoRootDir: location.mainWorktreeDir,
        log: (message) => this.orca.log(message),
      });
      const snapshot = await this.snapshotOf(location);
      this.orca.panels.post('backlog.updated', snapshot);
      return { ok: true, snapshot };
    } catch (error) {
      return formatMutationError(error);
    }
  }

  private async openBoard(input: OpenBoardPayload | undefined): Promise<OpenBoardResponse> {
    await this.refreshOrcaEnvironment();
    const key = readProjectKey(input);
    let location: ProjectLocation | null;
    let errorMessage: string | undefined;
    if (key) {
      location = await this.findProject(key);
      errorMessage = location ? undefined : MISMATCH_MESSAGE;
    } else {
      const active = await this.registry.resolveActive();
      location = active.kind === 'board' ? active.location : null;
      errorMessage = active.kind === 'none' ? active.errorMessage : undefined;
    }
    return openBacklogBoardTab({
      orca: this.orca,
      location,
      errorMessage,
      focusedContext: this.focusedContext,
      projectWorkspaces: location ? await this.registry.workspacesOf(location) : [],
      onBeforeWriteFile: () => {
        if (location) {
          this.watchers.suppress(location.key, 500);
        }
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
