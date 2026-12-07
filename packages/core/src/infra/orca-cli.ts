import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { BacklogError } from '../domain/errors.ts';

const execFileAsync = promisify(execFile);

export interface OrcaWorkerSummary {
  dispatchId: string;
  taskId: string;
  state: string;
  liveness: string;
  agent?: string;
  terminal?: string;
  workspace?: string;
}

export interface OrcaWorkerDetail {
  dispatchId: string;
  sessionId: string | null;
  terminalHandle: string | null;
  worktree: string | null;
  agent: string | null;
  model: string | null;
}

/**
 * Puerto para consultar trabajadores activos en Orca sin acoplarse al binario.
 */
export interface OrcaCliPort {
  isAvailable(): boolean;
  listWorkers(): Promise<OrcaWorkerSummary[]>;
  showWorker(dispatchId: string): Promise<OrcaWorkerDetail | null>;
}

export interface RawWorkerShowResponse {
  ok?: boolean;
  result?: {
    dispatchId?: string;
    dispatch?: {
      id?: string;
      processIncarnation?: string | null;
      assigneeHandle?: string | null;
      assigneePaneKey?: string | null;
    };
    worker?: {
      dispatchId?: string;
      worktreeId?: string | null;
      agentTerminalHandle?: string | null;
      effects?: Array<{
        kind?: string;
        role?: string;
        id?: string;
        sessionId?: string;
      }>;
      startOptions?: {
        worktree?: string | null;
        resolvedWorktreeId?: string | null;
        agent?: string;
        launch?: {
          effective?: { agent?: string; model?: string };
          requested?: { agent?: string; model?: string };
        };
      };
    };
    projection?: {
      provider?: { id?: string; model?: string };
      workspace?: { id?: string };
    };
    terminal?: string | null;
    terminalResource?: {
      terminalHandle?: string | null;
      endpointIncarnation?: string | null;
      worktreeId?: string | null;
    };
  };
}

interface RawWorkerListResponse {
  ok?: boolean;
  result?: { workers?: OrcaWorkerSummary[] };
}

function extractSessionFromIncarnation(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith('structured:')) {
    return value.slice('structured:'.length) || null;
  }
  if (value.startsWith('structured-agent-session-')) {
    const rest = value.slice('structured-agent-session-'.length);
    const colon = rest.indexOf(':');
    return (colon >= 0 ? rest.slice(0, colon) : rest) || null;
  }
  return null;
}

export function extractWorktreePath(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  let candidate = trimmed;
  const sep = trimmed.indexOf('::');
  if (sep >= 0) {
    candidate = trimmed.slice(sep + 2).trim();
  } else if (trimmed.startsWith('path:')) {
    candidate = trimmed.slice('path:'.length).trim();
  }
  if (candidate.startsWith('/') || /^[A-Za-z]:[/\\]/.test(candidate)) {
    return path.resolve(candidate);
  }
  return null;
}

/**
 * Extrae los datos de sesión, terminal, worktree y modelo de `worker-show --full`.
 */
export function parseWorkerShowResponse(
  raw: RawWorkerShowResponse,
  dispatchId: string,
): OrcaWorkerDetail | null {
  if (!raw.ok || !raw.result) return null;
  const res = raw.result;
  const terminalEffect = res.worker?.effects?.find(
    (item) => item.kind === 'terminal' && item.role === 'agent',
  );
  const worktreeEffect = res.worker?.effects?.find((item) => item.kind === 'worktree');

  const sessionId =
    terminalEffect?.sessionId ??
    extractSessionFromIncarnation(res.dispatch?.processIncarnation) ??
    extractSessionFromIncarnation(res.terminalResource?.endpointIncarnation) ??
    extractSessionFromIncarnation(res.dispatch?.assigneePaneKey) ??
    null;

  const terminalHandle =
    res.worker?.agentTerminalHandle ??
    terminalEffect?.id ??
    res.terminalResource?.terminalHandle ??
    res.dispatch?.assigneeHandle ??
    res.terminal ??
    null;

  const worktree =
    extractWorktreePath(res.worker?.worktreeId) ??
    extractWorktreePath(worktreeEffect?.id) ??
    extractWorktreePath(res.worker?.startOptions?.resolvedWorktreeId) ??
    extractWorktreePath(res.terminalResource?.worktreeId) ??
    extractWorktreePath(res.projection?.workspace?.id) ??
    extractWorktreePath(res.worker?.startOptions?.worktree) ??
    null;

  const effective = res.worker?.startOptions?.launch?.effective;
  const requested = res.worker?.startOptions?.launch?.requested;
  const agent =
    res.projection?.provider?.id ??
    effective?.agent ??
    requested?.agent ??
    res.worker?.startOptions?.agent ??
    null;
  const model = res.projection?.provider?.model ?? effective?.model ?? requested?.model ?? null;

  return {
    dispatchId: res.dispatch?.id ?? res.worker?.dispatchId ?? res.dispatchId ?? dispatchId,
    sessionId,
    terminalHandle,
    worktree,
    agent,
    model,
  };
}

/**
 * Adaptador real que invoca el binario indicado por `$ORCA_CLI_COMMAND`.
 */
export class CliOrcaAdapter implements OrcaCliPort {
  private readonly cliCommand: string | null;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    const cmd = env.ORCA_CLI_COMMAND?.trim();
    this.cliCommand = cmd && cmd.length > 0 ? cmd : null;
  }

  isAvailable(): boolean {
    return this.cliCommand !== null;
  }

  async listWorkers(): Promise<OrcaWorkerSummary[]> {
    if (!this.cliCommand) return [];
    try {
      const { stdout } = await execFileAsync(
        this.cliCommand,
        ['orchestration', 'worker-list', '--environment', 'local', '--json'],
        { encoding: 'utf8', timeout: 5_000 },
      );
      const parsed = JSON.parse(stdout) as RawWorkerListResponse;
      return parsed.ok && Array.isArray(parsed.result?.workers) ? parsed.result.workers : [];
    } catch {
      return [];
    }
  }

  async showWorker(dispatchId: string): Promise<OrcaWorkerDetail | null> {
    if (!this.cliCommand) return null;
    try {
      const { stdout } = await execFileAsync(
        this.cliCommand,
        ['orchestration', 'worker-show', '--dispatch', dispatchId, '--json', '--full'],
        { encoding: 'utf8', timeout: 5_000 },
      );
      const parsed = JSON.parse(stdout) as RawWorkerShowResponse;
      return parseWorkerShowResponse(parsed, dispatchId);
    } catch {
      return null;
    }
  }
}

export async function resolveDispatchAssignment(
  orca: OrcaCliPort,
  dispatchId: string,
  options: { sessionId?: string | null; worktree?: string | null } = {},
): Promise<{ sessionId: string | null; worktree: string | null }> {
  const normalizedWorktree =
    options.worktree !== undefined
      ? options.worktree
        ? path.resolve(options.worktree)
        : null
      : undefined;

  if (options.sessionId !== undefined && normalizedWorktree !== undefined) {
    return { sessionId: options.sessionId, worktree: normalizedWorktree };
  }

  if (!orca.isAvailable()) {
    return {
      sessionId: options.sessionId ?? null,
      worktree: normalizedWorktree ?? null,
    };
  }

  const detail = await orca.showWorker(dispatchId);
  if (!detail) {
    if (normalizedWorktree !== undefined || options.sessionId !== undefined) {
      return {
        sessionId: options.sessionId ?? null,
        worktree: normalizedWorktree ?? null,
      };
    }
    throw new BacklogError(
      'ACTOR_RESOLUTION_FAILED',
      `No se encontró el dispatch "${dispatchId}" en Orca (worker-show).`,
    );
  }

  return {
    sessionId: options.sessionId !== undefined ? options.sessionId : detail.sessionId,
    worktree: normalizedWorktree !== undefined ? normalizedWorktree : detail.worktree,
  };
}
