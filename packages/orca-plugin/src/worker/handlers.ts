import type { BacklogService, TicketId } from '../../vendor/backlog-core.mjs';
import { agentEventToRecord, type TrackedAgentRecord } from '../domain/index.ts';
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

    orca.panels.handle<CreateTicketPayload, WorkerMutationResponse>(
      'backlog.create',
      async (input) =>
        host.runMutation(() =>
          host
            .getOwnerService()
            .create(input)
            .then(() => undefined),
        ),
    ),

    orca.panels.handle<EditTicketPayload, WorkerMutationResponse>('backlog.edit', async (input) =>
      host.runMutation(async () => {
        const { id, ...patch } = input;
        await host.getOwnerService().edit(id, patch);
      }),
    ),

    orca.panels.handle<MoveTicketPayload, WorkerMutationResponse>('backlog.move', async (input) =>
      host.runMutation(async () => {
        await host.getOwnerService().move(input.id, input.to, {
          reason: input.reason,
          pr: input.pr,
          branch: input.branch,
        });
      }),
    ),

    orca.panels.handle<{ id: TicketId }, WorkerMutationResponse>('backlog.approve', async (input) =>
      host.runMutation(() =>
        host
          .getOwnerService()
          .approve(input.id)
          .then(() => undefined),
      ),
    ),

    orca.panels.handle<{ id: TicketId; reason: string }, WorkerMutationResponse>(
      'backlog.reject',
      async (input) =>
        host.runMutation(() =>
          host
            .getOwnerService()
            .reject(input.id, input.reason)
            .then(() => undefined),
        ),
    ),

    orca.panels.handle<ConvertProposalPayload, WorkerMutationResponse>(
      'backlog.convertProposal',
      async (input) =>
        host.runMutation(async () => {
          const service = host.getOwnerService();
          await service.edit(input.id, {
            parent: input.parent,
            type: input.type,
            phase: input.phase,
            area: input.area,
            role: input.role,
            size: input.size,
            priority: input.priority,
          });
          await service.approve(input.id);
          if (input.markReady) {
            await service.move(input.id, 'ready');
          }
        }),
    ),

    orca.panels.handle<{ id: TicketId; text: string }, WorkerMutationResponse>(
      'backlog.comment',
      async (input) =>
        host.runMutation(() =>
          host
            .getOwnerService()
            .log(input.id, input.text)
            .then(() => undefined),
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
