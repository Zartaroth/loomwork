import { BacklogError, type BacklogService, type TicketId } from '@loomwork/core';
import type {
  BacklogSnapshot,
  BoardMutationResponse,
  ConvertProposalPayload,
  CreateTicketPayload,
  EditTicketPayload,
  MoveTicketPayload,
} from '../protocol/index.ts';

export const BACKLOG_MUTATION_METHODS = [
  'backlog.create',
  'backlog.edit',
  'backlog.move',
  'backlog.approve',
  'backlog.reject',
  'backlog.convertProposal',
  'backlog.comment',
] as const;

export type BacklogMutationMethod = (typeof BACKLOG_MUTATION_METHODS)[number];

const MUTATION_METHOD_SET = new Set<string>(BACKLOG_MUTATION_METHODS);

export function isBacklogMutationMethod(method: string): method is BacklogMutationMethod {
  return MUTATION_METHOD_SET.has(method);
}

/**
 * Normalizes domain and unexpected errors into the `BoardMutationResponse` error shape.
 * Checks `error.code` structurally so errors from bundled copies of core still map cleanly.
 */
export function formatMutationError(error: unknown): BoardMutationResponse {
  if (error instanceof BacklogError) {
    return { ok: false, errorCode: error.code, errorMessage: error.message };
  }
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return { ok: false, errorCode: error.code, errorMessage: error.message };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { ok: false, errorCode: 'UNKNOWN_ERROR', errorMessage: message };
}

/** The project key a request carries, or null when it carries none. */
export function readProjectKey(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return null;
  }
  const key = (payload as { projectKey?: unknown }).projectKey;
  return typeof key === 'string' && key.length > 0 ? key : null;
}

/** Splits the project key off a request so it never reaches the service as ticket data. */
export function splitProjectKey(payload: unknown): { projectKey: string | null; rest: unknown } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { projectKey: null, rest: payload };
  }
  const { projectKey: _projectKey, ...rest } = payload as Record<string, unknown>;
  return { projectKey: readProjectKey(payload), rest };
}

function asRecord(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new BacklogError('VALIDATION_ERROR', 'Expected an object payload.');
  }
  return payload as Record<string, unknown>;
}

/**
 * Executes a host-neutral `backlog.*` mutation against a `BacklogService` configured for the caller.
 */
export async function executeBacklogMutation(
  service: BacklogService,
  method: BacklogMutationMethod,
  rawPayload: unknown,
): Promise<void> {
  const payload = splitProjectKey(rawPayload).rest;
  switch (method) {
    case 'backlog.create': {
      await service.create(payload as CreateTicketPayload);
      return;
    }
    case 'backlog.edit': {
      const { id, ...patch } = asRecord(payload) as unknown as EditTicketPayload;
      await service.edit(id, patch);
      return;
    }
    case 'backlog.move': {
      const input = asRecord(payload) as unknown as MoveTicketPayload;
      await service.move(input.id, input.to, {
        reason: input.reason,
        pr: input.pr,
        branch: input.branch,
      });
      return;
    }
    case 'backlog.approve': {
      const input = asRecord(payload) as { id: TicketId };
      await service.approve(input.id);
      return;
    }
    case 'backlog.reject': {
      const input = asRecord(payload) as { id: TicketId; reason: string };
      await service.reject(input.id, input.reason);
      return;
    }
    case 'backlog.convertProposal': {
      const input = asRecord(payload) as unknown as ConvertProposalPayload;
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
      return;
    }
    case 'backlog.comment': {
      const input = asRecord(payload) as { id: TicketId; text: string };
      await service.log(input.id, input.text);
      return;
    }
  }
}

export interface DispatchMutationOptions {
  buildSnapshot?: () => Promise<BacklogSnapshot>;
}

/**
 * Dispatches a `backlog.*` mutation and returns a `BoardMutationResponse` matching the host protocol.
 */
export async function dispatchBacklogMutation(
  service: BacklogService,
  method: BacklogMutationMethod,
  payload: unknown,
  options: DispatchMutationOptions = {},
): Promise<BoardMutationResponse> {
  try {
    await executeBacklogMutation(service, method, payload);
    if (options.buildSnapshot) {
      const snapshot = await options.buildSnapshot();
      return { ok: true, snapshot };
    }
    return { ok: true };
  } catch (error) {
    return formatMutationError(error);
  }
}
