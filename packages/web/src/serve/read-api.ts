import type { IncomingMessage, ServerResponse } from 'node:http';
import { isBacklogMutationMethod } from '@loomwork/board-ui/backend';
import type { BacklogSnapshot, PanelUiState, SelectTicketPayload } from '@loomwork/board-ui';
import type { TicketId } from '@loomwork/core';
import { readJsonObjectBody, sendJson } from '../server/api.ts';
import { snapshotForViewer } from './filter.ts';
import type { Viewer } from './viewers.ts';

export interface ReadApi {
  handle(method: string, viewer: Viewer, req: IncomingMessage, res: ServerResponse): Promise<void>;
}

function mergeUiState(current: PanelUiState, patch: PanelUiState): PanelUiState {
  return {
    ...current,
    ...patch,
    ...(current.collapsedListGroups || patch.collapsedListGroups
      ? { collapsedListGroups: { ...current.collapsedListGroups, ...patch.collapsedListGroups } }
      : {}),
  };
}

/**
 * The only RPC methods of the serve mode. Writes answer `405`. `setUiState` and `selectTicket`
 * keep their state in memory per viewer: nothing reaches the disk.
 */
export function createReadApi(buildSnapshot: () => Promise<BacklogSnapshot>): ReadApi {
  const uiStates = new Map<string, PanelUiState>();

  return {
    async handle(method, viewer, req, res) {
      if (isBacklogMutationMethod(method)) {
        res.setHeader('Allow', 'backlog.snapshot, backlog.refresh, backlog.getUiState');
        sendJson(res, 405, {
          ok: false,
          errorCode: 'READ_ONLY',
          errorMessage: 'This board is read-only.',
        });
        return;
      }

      let payload: Record<string, unknown>;
      try {
        payload = await readJsonObjectBody(req);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Invalid request body.';
        sendJson(res, 400, { ok: false, errorCode: 'BAD_REQUEST', errorMessage: message });
        return;
      }

      switch (method) {
        case 'backlog.snapshot':
        case 'backlog.refresh':
          sendJson(res, 200, snapshotForViewer(await buildSnapshot(), viewer));
          return;
        case 'backlog.getUiState':
          sendJson(res, 200, uiStates.get(viewer.name) ?? {});
          return;
        case 'backlog.setUiState': {
          // The board serves one project: the key the client sends is not part of the saved state
          const { projectKey: _projectKey, ...state } = payload;
          uiStates.set(
            viewer.name,
            mergeUiState(uiStates.get(viewer.name) ?? {}, state as PanelUiState),
          );
          sendJson(res, 200, { ok: true });
          return;
        }
        case 'backlog.selectTicket': {
          const input = payload as Partial<SelectTicketPayload>;
          sendJson(res, 200, {
            ok: true,
            selectedTicketId: (input.ticketId ?? null) as TicketId | null,
            panelVisible: true,
          });
          return;
        }
        default:
          sendJson(res, 404, {
            ok: false,
            errorCode: 'UNKNOWN_METHOD',
            errorMessage: `Unknown method: ${method}`,
          });
      }
    },
  };
}
