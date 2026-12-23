import type { BacklogService } from '../../vendor/backlog-core.mjs';
import { agentEventToRecord, type TrackedAgentRecord } from '../domain/index.ts';
import { BACKLOG_MUTATION_METHODS, executeBacklogMutation } from '@loomwork/board-ui/backend';
import type {
  BacklogSnapshot,
  OpenBoardResponse,
  PanelAckPayload,
  PanelUiState,
  SelectTicketPayload,
  SelectTicketResponse,
} from '@loomwork/board-ui';
import type { Disposable, OrcaWorkerApi, WorkspaceContext } from '../types/index.ts';
import { BOARD_FILE_NAME } from './open-board.ts';
import type { WorkerMutationResponse } from './controller.ts';
import type { WorkerUiStateCoordinator } from './ui-state.ts';

export interface WorkerHandlerHost {
  orca: OrcaWorkerApi;
  uiState: WorkerUiStateCoordinator;
  buildSnapshot(refreshEnv?: boolean): Promise<BacklogSnapshot>;
  broadcastSnapshot(): Promise<void>;
  getOwnerService(): BacklogService;
  runMutation(fn: () => Promise<void>): Promise<WorkerMutationResponse>;
  openBoard(): Promise<OpenBoardResponse>;
  upsertAgentRecord(record: TrackedAgentRecord): void;
  setFocusedContext(context: WorkspaceContext | null): void;
  refreshEnvironment(): Promise<void>;
}

export function registerWorkerPanelHandlers(host: WorkerHandlerHost): Disposable[] {
  const { orca, uiState } = host;
  return [
    orca.panels.handle('backlog.snapshot', async () => host.buildSnapshot(true)),
    orca.panels.handle('backlog.refresh', async () => host.buildSnapshot(true)),

    ...BACKLOG_MUTATION_METHODS.map((method) =>
      orca.panels.handle<unknown, WorkerMutationResponse>(method, async (input) =>
        host.runMutation(() => executeBacklogMutation(host.getOwnerService(), method, input)),
      ),
    ),

    orca.panels.handle<{ workspaceId: string }, { ok: boolean; error?: string }>(
      'backlog.openWorktree',
      async (input) => {
        if (!orca.host.has('workspace.open')) {
          return { ok: false, error: 'This Orca version does not support opening worktrees.' };
        }
        try {
          await orca.host.call('workspace.open', { workspaceId: input.workspaceId });
          return { ok: true };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : String(error) };
        }
      },
    ),

    orca.panels.handle<{ terminalId: string }, { ok: boolean; error?: string }>(
      'backlog.focusWorkerChat',
      async (input) => {
        if (!orca.host.has('terminal.focus')) {
          return { ok: false, error: 'This Orca version does not support focusing terminals.' };
        }
        try {
          const res = await orca.host.call('terminal.focus', {
            terminalId: input.terminalId,
          });
          return { ok: res.focused };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : String(error) };
        }
      },
    ),

    orca.panels.handle<Record<string, never>, PanelUiState>('backlog.getUiState', async () =>
      uiState.getUiState(),
    ),

    orca.panels.handle<PanelUiState, { ok: true }>('backlog.setUiState', async (input) => {
      const merged = await uiState.setUiState(input);
      orca.panels.post('backlog.uiState', merged);
      return { ok: true };
    }),

    orca.panels.handle<PanelAckPayload, { ok: true }>('backlog.panelAck', async (input) => {
      uiState.ackPanelProbe(input.probeId, input.visible);
      return { ok: true };
    }),

    orca.panels.handle<SelectTicketPayload, SelectTicketResponse>(
      'backlog.selectTicket',
      async (input) => uiState.selectTicket(input),
    ),

    orca.panels.handle<Record<string, never>, OpenBoardResponse>('backlog.openBoard', async () =>
      host.openBoard(),
    ),

    orca.panels.handle<{ path: string }, BacklogSnapshot>(
      'backlog.setLoomworkPath',
      async (input) => {
        await orca.settings.set('loomworkPath', input.path);
        return host.buildSnapshot(true);
      },
    ),
  ];
}

export function registerWorkerCommandsAndEvents(host: WorkerHandlerHost): Disposable[] {
  const { orca } = host;
  return [
    orca.commands.register('openBoard', async () => {
      const res = await host.openBoard();
      if (!res.ok) {
        throw new Error(res.error ?? 'Could not open the backlog board.');
      }
      return `Board opened: ${res.path ?? BOARD_FILE_NAME}`;
    }),

    orca.events.on('agent.status.changed', async (payload) => {
      host.upsertAgentRecord(agentEventToRecord(payload));
      await host.broadcastSnapshot();
    }),

    orca.events.on('workspace.changed', async (payload) => {
      host.setFocusedContext(payload.context);
      await host.refreshEnvironment();
      await host.broadcastSnapshot();
    }),

    orca.settings.onDidChange((change) => {
      if (change.key === 'loomworkPath') {
        void host.buildSnapshot(true).then((snapshot) => {
          orca.panels.post('backlog.updated', snapshot);
        });
      }
    }),
  ];
}
