import { existsSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import {
  BacklogService,
  LOOMWORK_CONFIG_FILE,
  resolveBacklogLocations,
  type ActorContext,
  type TicketId,
  type TicketPhase,
} from '@loomwork/core';
import {
  DEFAULT_FILTERS,
  type BacklogSnapshot,
  type PanelUiState,
  type SelectTicketPayload,
} from '@loomwork/board-ui';
import {
  createBacklogSnapshot,
  dispatchBacklogMutation,
  isBacklogMutationMethod,
  type SnapshotLocation,
} from '@loomwork/board-ui/backend';

const MAX_BODY_BYTES = 1024 * 1024;

export const WEB_OWNER_ACTOR: ActorContext = {
  role: 'owner',
  tier: null,
  actor: 'owner',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'Owner action from the local web board (explicit identity).',
};

function buildSanitizedWebEnv(sourceEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const sanitized: NodeJS.ProcessEnv = { ...sourceEnv };
  delete sanitized.ORCA_AGENT_SESSION_ID;
  delete sanitized.ORCA_TERMINAL_HANDLE;
  delete sanitized.LOOMWORK_ROLE;
  delete sanitized.LOOMWORK_TIER;
  return sanitized;
}

class BadRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BadRequestError';
  }
}

export async function readJsonObjectBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new BadRequestError('Request body exceeds maximum size.');
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (raw.length === 0) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BadRequestError('Malformed JSON request body.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new BadRequestError('Request body must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(payload);
}

export interface WebApiOptions {
  cwd: string;
  initialPhase?: TicketPhase;
  beforeMutation?: () => void;
  onMutated?: (snapshot: BacklogSnapshot) => void;
  onLocationResolved?: (location: SnapshotLocation) => void;
}

export interface WebApiContext {
  buildSnapshot: () => Promise<BacklogSnapshot>;
  handleApiPost: (method: string, req: IncomingMessage, res: ServerResponse) => Promise<void>;
}

export function createWebApiContext(options: WebApiOptions): WebApiContext {
  const env = buildSanitizedWebEnv(process.env);
  const service = new BacklogService({
    cwd: options.cwd,
    env,
    actorOverride: WEB_OWNER_ACTOR,
  });

  let uiState: PanelUiState =
    options.initialPhase !== undefined
      ? { filters: { ...DEFAULT_FILTERS, phase: options.initialPhase } }
      : {};

  async function resolveLocation(): Promise<SnapshotLocation> {
    try {
      const loc = await resolveBacklogLocations(options.cwd);
      const initialized = existsSync(path.join(loc.backlogDir, LOOMWORK_CONFIG_FILE));
      const resolved: SnapshotLocation = initialized
        ? {
            backlogDir: loc.backlogDir,
            mainWorktreeDir: loc.mainWorktreeDir,
            source: 'workspace',
          }
        : {
            backlogDir: null,
            mainWorktreeDir: loc.mainWorktreeDir,
            source: 'none',
          };
      options.onLocationResolved?.(resolved);
      return resolved;
    } catch (error) {
      const failed: SnapshotLocation = {
        backlogDir: null,
        mainWorktreeDir: null,
        source: 'none',
        errorMessage: error instanceof Error ? error.message : String(error),
      };
      options.onLocationResolved?.(failed);
      return failed;
    }
  }

  async function buildSnapshot(): Promise<BacklogSnapshot> {
    const location = await resolveLocation();
    return createBacklogSnapshot({
      service,
      location,
      actor: WEB_OWNER_ACTOR,
    });
  }

  function mergeUiState(patch: PanelUiState): PanelUiState {
    uiState = {
      ...uiState,
      ...patch,
      ...(uiState.collapsedListGroups || patch.collapsedListGroups
        ? {
            collapsedListGroups: {
              ...uiState.collapsedListGroups,
              ...patch.collapsedListGroups,
            },
          }
        : {}),
    };
    return uiState;
  }

  async function handleApiPost(
    method: string,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    let payload: Record<string, unknown>;
    try {
      payload = await readJsonObjectBody(req);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid request body.';
      sendJson(res, 400, { ok: false, errorCode: 'BAD_REQUEST', errorMessage: message });
      return;
    }

    if (method === 'backlog.snapshot' || method === 'backlog.refresh') {
      sendJson(res, 200, await buildSnapshot());
      return;
    }

    if (method === 'backlog.getUiState') {
      sendJson(res, 200, uiState);
      return;
    }

    if (method === 'backlog.setUiState') {
      // The board serves one project: the key the client sends is not part of the saved state
      const { projectKey: _projectKey, ...state } = payload;
      mergeUiState(state as PanelUiState);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === 'backlog.selectTicket') {
      const input = payload as Partial<SelectTicketPayload>;
      sendJson(res, 200, {
        ok: true,
        selectedTicketId: (input.ticketId ?? null) as TicketId | null,
        panelVisible: true,
      });
      return;
    }

    if (isBacklogMutationMethod(method)) {
      options.beforeMutation?.();
      const result = await dispatchBacklogMutation(service, method, payload, {
        buildSnapshot,
      });
      if (result.ok && result.snapshot) {
        options.onMutated?.(result.snapshot);
      }
      sendJson(res, 200, result);
      return;
    }

    sendJson(res, 404, {
      ok: false,
      errorCode: 'UNKNOWN_METHOD',
      errorMessage: `Unknown method: ${method}`,
    });
  }

  return { buildSnapshot, handleApiPost };
}
